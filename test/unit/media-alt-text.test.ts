/**
 * Alt text: stored on the image's media library doc, sent by each publisher
 * that has a field for it, refused (never truncated) when over a platform cap.
 *
 * Pinned here per platform: the field name and endpoint the docs give, that an
 * undescribed image sends nothing, and that the lookup is one query per post.
 */

const mediaDocs: Array<Record<string, unknown>> = []
const mediaQueries: unknown[][] = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => {
          if (name !== 'media') return { docs: [] }
          const urls = filters.url as string[]
          mediaQueries.push(urls)
          return {
            docs: mediaDocs
              .filter((d) => d.workspaceId === filters.workspaceId && urls.includes(d.url as string))
              .map((d) => ({ data: () => d })),
          }
        },
      }
      return { ...query, doc: () => ({ update: jest.fn() }) }
    },
  }),
  getAdminStorage: () => ({
    bucket: () => ({
      name: 'bucket',
      file: () => ({
        exists: async () => [true],
        getMetadata: async () => [{ contentType: 'image/jpeg' }],
        download: async () => [Buffer.from('img')],
        getSignedUrl: async () => ['https://signed.example.com/img.jpg'],
      }),
    }),
  }),
}))

jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptImageForPlatform: async (buffer: Buffer, _p: string, contentType: string) => ({
    wasProcessed: false,
    buffer,
    contentType,
  }),
  adaptAndUploadForPlatform: async () => ({ wasProcessed: true, url: 'https://cdn.example.com/adapted.jpg' }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: async () => undefined }))
jest.mock('@/lib/platforms/instagram/token', () => ({
  isInstagramTokenExpired: () => false,
  refreshInstagramToken: jest.fn(),
}))
jest.mock('pdf-to-png-converter', () => ({ pdfToPng: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))

import {
  ALT_TEXT_MAX_LENGTH,
  altTextPlatformsOverLimit,
  altTextProblem,
  normalizeAltText,
} from '@/lib/media/alt-text'
import { altTextToSend, getMediaAltTextsByUrl } from '@/lib/media/media-alt-text'
import { escapeLittleText, toLittleText } from '@/lib/platforms/linkedin/little-text'
import { isPreflightRejection } from '@/lib/platforms/common/error-parser'
import { publishToPinterest } from '@/lib/platforms/pinterest/publisher'
import { publishToX } from '@/lib/platforms/x/publisher'
import { publishToLinkedIn } from '@/lib/platforms/linkedin/publisher'
import { publishToFacebook } from '@/lib/platforms/facebook/publisher'
import { publishToInstagram } from '@/lib/platforms/instagram/publisher'
import type { ScheduledPost, SocialAccount, UserTag } from '@/types/database'

const IMG_A = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fa.jpg?alt=media&token=t'
const IMG_B = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/media%2Fb.jpg?alt=media&token=t'

function describe_(url: string, altText: string) {
  mediaDocs.push({ workspaceId: 'ws1', url, altText })
}

function post(mediaUrls: string[], meta: Record<string, unknown> = {}): ScheduledPost {
  return {
    id: 'p1',
    workspaceId: 'ws1',
    content: { text: 'Fresh bread (today) #baking', mediaUrls },
    platformMetadata: { acc1: meta },
  } as unknown as ScheduledPost
}

function account(platform: string, extra: Record<string, unknown> = {}): SocialAccount {
  return {
    id: 'acc1',
    accountName: 'Bakery',
    accountId: '123',
    accessToken: 'tok',
    platform,
    ...extra,
  } as unknown as SocialAccount
}

type Call = { url: string; init?: RequestInit }

function mockFetch(respond: (url: string, init?: RequestInit) => Partial<Response> | undefined = () => undefined) {
  const calls: Call[] = []
  global.fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const custom = respond(url, init)
    return {
      ok: true,
      status: 201,
      headers: new Headers({ 'x-restli-id': 'urn:li:share:1' }),
      json: async () => ({ id: '999', data: { id: '777' } }),
      text: async () => '',
      clone() {
        return this as Response
      },
      ...custom,
    } as Response
  }) as unknown as typeof fetch
  return calls
}

const jsonBody = (call: Call | undefined) => JSON.parse(String(call?.init?.body))

beforeEach(() => {
  mediaDocs.length = 0
  mediaQueries.length = 0
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('alt text rules', () => {
  it('normalizes to trimmed text, null for nothing, undefined for not-text', () => {
    expect(normalizeAltText('  a dog  ')).toBe('a dog')
    expect(normalizeAltText('   ')).toBeNull()
    expect(normalizeAltText(null)).toBeNull()
    expect(normalizeAltText(42)).toBeUndefined()
  })

  it('names only the platforms whose cap is exceeded', () => {
    expect(altTextPlatformsOverLimit('x'.repeat(500))).toEqual([])
    expect(altTextPlatformsOverLimit('x'.repeat(501))).toEqual(['pinterest'])
    expect(altTextProblem('pinterest', 'x'.repeat(501))).toMatch(/Pinterest accepts at most 500/)
    expect(altTextProblem('x', 'x'.repeat(ALT_TEXT_MAX_LENGTH))).toBeNull()
  })

  it('refuses over-cap text as a pre-flight rejection, sends nothing when absent', () => {
    const texts = new Map([[IMG_A, 'y'.repeat(501)]])
    expect(altTextToSend('pinterest', texts, IMG_B)).toBeUndefined()
    let thrown: unknown
    try {
      altTextToSend('pinterest', texts, IMG_A)
    } catch (error) {
      thrown = error
    }
    expect(isPreflightRejection(thrown)).toBe(true)
  })

  it('reads all of a post in one query per 30 URLs', async () => {
    describe_(IMG_A, 'A loaf')
    const urls = [IMG_A, ...Array.from({ length: 40 }, (_, i) => `https://x/${i}.jpg`)]
    const found = await getMediaAltTextsByUrl('ws1', urls)
    expect(found.get(IMG_A)).toBe('A loaf')
    expect(mediaQueries).toHaveLength(2)
  })
})

describe('little text (LinkedIn /rest/posts commentary)', () => {
  it('escapes reserved characters but keeps hashtags', () => {
    expect(escapeLittleText('a (b) *c*')).toBe('a \\(b\\) \\*c\\*')
    expect(toLittleText('Fresh (today) #baking')).toBe('Fresh \\(today\\) #baking')
  })

  it('writes mentions inline', () => {
    const tags = [{ username: 'Acme', platformId: 'urn:li:organization:9', platform: 'linkedin' }] as UserTag[]
    expect(toLittleText('Hi @Acme!', tags)).toBe('Hi @[Acme](urn:li:organization:9)!')
  })
})

describe('Pinterest', () => {
  it('sends alt_text on the pin', async () => {
    describe_(IMG_A, 'A loaf on a board')
    const calls = mockFetch()
    await publishToPinterest(account('pinterest'), post([IMG_A], { boardId: 'b1' }))
    const pin = calls.find((c) => c.url.endsWith('/v5/pins'))
    expect(jsonBody(pin)).toMatchObject({ alt_text: 'A loaf on a board' })
  })

  it('sends none for an undescribed image', async () => {
    const calls = mockFetch()
    await publishToPinterest(account('pinterest'), post([IMG_A], { boardId: 'b1' }))
    expect(jsonBody(calls.find((c) => c.url.endsWith('/v5/pins')))).not.toHaveProperty('alt_text')
  })

  it('refuses alt text over 500 before creating the pin', async () => {
    describe_(IMG_A, 'z'.repeat(501))
    const calls = mockFetch()
    await expect(publishToPinterest(account('pinterest'), post([IMG_A], { boardId: 'b1' }))).rejects.toMatchObject({
      isPreflightRejection: true,
    })
    expect(calls.find((c) => c.url.endsWith('/v5/pins'))).toBeUndefined()
  })
})

describe('X', () => {
  it('sets alt text through /2/media/metadata after the upload', async () => {
    describe_(IMG_A, 'A loaf')
    const calls = mockFetch()
    await publishToX(account('x'), post([IMG_A, IMG_B]))
    const meta = calls.filter((c) => c.url === 'https://api.x.com/2/media/metadata')
    expect(meta).toHaveLength(1)
    expect(jsonBody(meta[0])).toEqual({ id: '777', metadata: { alt_text: { text: 'A loaf' } } })
    expect(mediaQueries).toHaveLength(1)
  })
})

describe('LinkedIn', () => {
  it('posts described images through the Images API and /rest/posts with altText', async () => {
    describe_(IMG_A, 'A loaf')
    const calls = mockFetch((url) =>
      url.includes('/rest/images?action=initializeUpload')
        ? { json: async () => ({ value: { uploadUrl: 'https://upload.example.com/x', image: 'urn:li:image:A' } }) }
        : undefined
    )
    await publishToLinkedIn(account('linkedin'), post([IMG_A]))
    const restPost = calls.find((c) => c.url === 'https://api.linkedin.com/rest/posts')
    expect(jsonBody(restPost)).toMatchObject({
      commentary: 'Fresh bread \\(today\\) #baking',
      content: { media: { id: 'urn:li:image:A', altText: 'A loaf' } },
    })
    expect(calls.some((c) => c.url.includes('ugcPosts'))).toBe(false)
  })

  it('uses multiImage for several images, alt text only where described', async () => {
    describe_(IMG_A, 'A loaf')
    let n = 0
    const calls = mockFetch((url) =>
      url.includes('/rest/images?action=initializeUpload')
        ? { json: async () => ({ value: { uploadUrl: 'https://upload.example.com/x', image: `urn:li:image:${++n}` } }) }
        : undefined
    )
    await publishToLinkedIn(account('linkedin'), post([IMG_A, IMG_B]))
    const body = jsonBody(calls.find((c) => c.url === 'https://api.linkedin.com/rest/posts'))
    expect(body.content.multiImage.images).toEqual([
      { id: 'urn:li:image:1', altText: 'A loaf' },
      { id: 'urn:li:image:2' },
    ])
  })

  it('keeps the UGC path when nothing is described', async () => {
    const calls = mockFetch((url) =>
      url.includes('/v2/assets?action=registerUpload')
        ? {
            json: async () => ({
              value: {
                asset: 'urn:li:digitalmediaAsset:A',
                uploadMechanism: {
                  'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': { uploadUrl: 'https://u.example.com' },
                },
              },
            }),
          }
        : undefined
    )
    await publishToLinkedIn(account('linkedin'), post([IMG_A])).catch(() => undefined)
    expect(calls.some((c) => c.url.includes('/v2/ugcPosts'))).toBe(true)
    expect(calls.some((c) => c.url.includes('/rest/images'))).toBe(false)
  })
})

describe('Facebook', () => {
  it('sends alt_text_custom on the photo upload', async () => {
    describe_(IMG_A, 'A loaf')
    const calls = mockFetch()
    await publishToFacebook(account('facebook'), post([IMG_A, IMG_B]))
    const photos = calls.filter((c) => c.url.endsWith('/photos'))
    expect(photos).toHaveLength(2)
    expect((photos[0].init?.body as FormData).get('alt_text_custom')).toBe('A loaf')
    expect((photos[1].init?.body as FormData).get('alt_text_custom')).toBeNull()
  })
})

describe('Instagram', () => {
  it('sends alt_text on a feed image container, not on a story', async () => {
    describe_(IMG_A, 'A loaf')
    // Fail after the container request so the test never reaches the status poll.
    const calls = mockFetch((url) => (url.endsWith('/media') ? { ok: false, status: 500, text: async () => 'stop' } : undefined))
    await publishToInstagram(account('instagram'), post([IMG_A])).catch(() => undefined)
    expect(jsonBody(calls.find((c) => c.url.endsWith('/media')))).toMatchObject({ alt_text: 'A loaf' })

    const storyCalls = mockFetch((url) => (url.endsWith('/media') ? { ok: false, status: 500, text: async () => 'stop' } : undefined))
    await publishToInstagram(account('instagram'), post([IMG_A], { publishType: 'story' })).catch(() => undefined)
    expect(jsonBody(storyCalls.find((c) => c.url.endsWith('/media')))).not.toHaveProperty('alt_text')
  })
})
