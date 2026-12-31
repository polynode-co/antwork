/**
 * @jest-environment node
 *
 * TikTok photo posts (#506): 1 to 35 images go out as one post through
 * TikTok's content endpoint, as JPEG links on our own domain that TikTok
 * downloads. TikTok's API is mocked throughout.
 *
 * https://developers.tiktok.com/doc/content-posting-api-reference-photo-post
 */
import { createHmac, createHash } from 'node:crypto'
import sharp from 'sharp'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { publishToTikTok } from '@/lib/platforms/tiktok/publisher'
import { PHOTO_LINK_TTL_SECONDS, tiktokPhotoLink, verifyTikTokPhotoToken } from '@/lib/platforms/tiktok/photo-links'
import { GET } from '@/app/api/media/tiktok-photo/[token]/route'
import { isTikTokPublishId } from '@/lib/platforms/tiktok/post-url'
import { isPreflightRejection, parsePlatformError } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'

interface Stored { bytes: Buffer; contentType: string }
const mockFiles = new Map<string, Stored>()
const mockAccountUpdates: Record<string, unknown>[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ data: () => undefined }),
        update: async (patch: Record<string, unknown>) => void mockAccountUpdates.push(patch),
      }),
    }),
  }),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [mockFiles.has(path)],
        getMetadata: async () => [{ contentType: mockFiles.get(path)?.contentType, size: mockFiles.get(path)?.bytes.length }],
        download: async () => [mockFiles.get(path)!.bytes],
        save: async (bytes: Buffer, opts: { contentType: string }) => void mockFiles.set(path, { bytes, contentType: opts.contentType }),
      }),
    }),
  }),
}))
jest.mock('@/lib/platforms/tiktok/creator-info', () => ({
  ...jest.requireActual('@/lib/platforms/tiktok/creator-info'),
  fetchTikTokCreatorInfo: jest.fn(async () => ({
    privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: false,
    stitchDisabled: false,
    maxVideoPostDurationSec: 600,
    nickname: 'Creator',
    avatarUrl: null,
  })),
}))

const CONTENT_INIT = 'https://open.tiktokapis.com/v2/post/publish/content/init/'
const STATUS = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/'
const ACCOUNT = { id: 'acc_tt', accountName: 'Antwork', accessToken: 'tok', lastSyncAt: new Date() } as unknown as SocialAccount
const CHOICES = { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true, allowDuet: true, allowStitch: true, brandOrganic: true, aiGenerated: true }

const url = (path: string) => `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`

function post(paths: string[], config: Record<string, unknown> = CHOICES): ScheduledPost {
  return {
    id: 'p1',
    workspaceId: 'ws1',
    accountId: 'acc_tt',
    platform: 'tiktok',
    status: 'scheduled',
    content: { text: 'Seven slides #tiktok', mediaUrls: paths.map(url) },
    platformMetadata: { acc_tt: config },
  } as unknown as ScheduledPost
}

let png: Buffer
let initAnswer: { ok: boolean; status: number; body: unknown }
let statusBody: string
let fetchMock: jest.Mock

const initCalls = () => fetchMock.mock.calls.filter(([u]) => u !== STATUS)
const initBody = () => JSON.parse(initCalls()[0][1].body)
const addPngs = (n: number) => {
  const paths = Array.from({ length: n }, (_, i) => `media/slide-${i + 1}.png`)
  for (const p of paths) mockFiles.set(p, { bytes: png, contentType: 'image/png' })
  return paths
}
const tokenOf = (link: string) => link.split('/').pop()!

beforeAll(async () => {
  // Taller than TikTok takes, with transparency.
  png = await sharp({ create: { width: 1200, height: 2400, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 0.5 } } }).png().toBuffer()
})

beforeEach(() => {
  jest.clearAllMocks()
  mockFiles.clear()
  mockAccountUpdates.length = 0
  process.env.APP_URL = 'https://antwork.io'
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  for (const m of ['log', 'warn', 'error'] as const) jest.spyOn(console, m).mockImplementation(() => {})
  initAnswer = { ok: true, status: 200, body: { data: { publish_id: 'p_pub_url~v2.123' }, error: { code: 'ok' } } }
  statusBody = '{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7611111111111111234]},"error":{"code":"ok"}}'
  // The status waits run at once; every other timer is left alone.
  const realSetTimeout = global.setTimeout
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) =>
    ms === 5000 || ms === 10000 ? (fn(), 0) : realSetTimeout(fn, ms)) as never)
  fetchMock = jest.fn(async (u: string) =>
    u === STATUS
      ? { ok: true, status: 200, text: async () => statusBody }
      : { ...initAnswer, statusText: '', json: async () => initAnswer.body, text: async () => JSON.stringify(initAnswer.body) },
  )
  ;(global as unknown as { fetch: unknown }).fetch = fetchMock
})

afterEach(() => jest.restoreAllMocks())

describe('publishing a TikTok photo post', () => {
  it('sends 7 PNGs as one photo post, with the caption and the choices photos have', async () => {
    const out = await publishToTikTok(ACCOUNT, post(addPngs(7)))
    expect(out).toEqual({
      postId: '7611111111111111234',
      publishedUrl: 'https://www.tiktok.com/@/video/7611111111111111234',
      publishId: 'p_pub_url~v2.123',
    })

    expect(initCalls()).toHaveLength(1)
    expect(initCalls()[0][0]).toBe(CONTENT_INIT)
    const body = initBody()
    expect(body).toEqual({
      media_type: 'PHOTO',
      post_mode: 'DIRECT_POST',
      post_info: {
        description: 'Seven slides #tiktok',
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_comment: false,
        auto_add_music: false,
        brand_content_toggle: false,
        brand_organic_toggle: true,
      },
      source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: expect.any(Array) },
      is_aigc: true,
    })
    expect(new Set(body.source_info.photo_images).size).toBe(7)
    expect(body.source_info.photo_images.every((l: string) => l.startsWith('https://antwork.io/api/media/tiktok-photo/'))).toBe(true)
  })

  it('serves each link as a JPEG TikTok takes, without a redirect', async () => {
    await publishToTikTok(ACCOUNT, post(addPngs(1)))
    const token = tokenOf(initBody().source_info.photo_images[0])
    const res = await GET({} as never, { params: Promise.resolve({ token }) })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata()
    expect(meta).toMatchObject({ format: 'jpeg', width: 960, height: 1920 })
  })

  it('keeps the photos in the post\'s order', async () => {
    const paths = addPngs(3)
    const widths = [100, 200, 300]
    for (const [i, p] of paths.entries()) {
      mockFiles.set(p, {
        bytes: await sharp({ create: { width: widths[i], height: 100, channels: 3, background: '#fff' } }).png().toBuffer(),
        contentType: 'image/png',
      })
    }
    await publishToTikTok(ACCOUNT, post(paths))
    const sent = await Promise.all(
      initBody().source_info.photo_images.map(async (l: string) => (await sharp(mockFiles.get(verifyTikTokPhotoToken(tokenOf(l))!)!.bytes).metadata()).width),
    )
    expect(sent).toEqual(widths)
  })

  it('remembers the answers without touching the last Duet and Stitch ones', async () => {
    await publishToTikTok(ACCOUNT, post(addPngs(2)))
    const keys = Object.keys(mockAccountUpdates[0])
    expect(keys).toContain('tiktokLastSettings.privacyLevel')
    expect(keys.some((k) => /Duet|Stitch/.test(k))).toBe(false)
  })

  it('hands the photos to the TikTok app with the caption when the user finishes there', async () => {
    statusBody = '{"data":{"status":"SEND_TO_USER_INBOX"},"error":{"code":"ok"}}'
    const out = await publishToTikTok(ACCOUNT, post(addPngs(2), { sendToApp: true }))
    expect(out).toEqual({ sentToApp: true, publishId: 'p_pub_url~v2.123' })
    const body = initBody()
    expect(body).toMatchObject({ media_type: 'PHOTO', post_mode: 'MEDIA_UPLOAD', post_info: { description: 'Seven slides #tiktok' } })
    expect(Object.keys(body.post_info)).toEqual(['description'])
    expect(body).not.toHaveProperty('is_aigc')
  })

  it('fails with TikTok\'s reason when TikTok refuses the photos', async () => {
    statusBody = '{"data":{"status":"FAILED","fail_reason":"photo_pull_failed"},"error":{"code":"ok"}}'
    const error = (await publishToTikTok(ACCOUNT, post(addPngs(2))).catch((e: unknown) => e)) as Error
    expect(error.message).toBe('TikTok upload failed: photo_pull_failed')
    expect(parsePlatformError(error, 'tiktok').actionableAdvice).toContain('publish it again')
  })

  it('reads as processing, not published, when TikTok\'s status cannot be read', async () => {
    fetchMock.mockImplementation(async (u: string) =>
      u === STATUS
        ? { ok: false, status: 500, text: async () => 'down' }
        : { ok: true, status: 200, json: async () => initAnswer.body },
    )
    const out = await publishToTikTok(ACCOUNT, post(addPngs(2), { ...CHOICES, privacyLevel: 'SELF_ONLY' }))
    expect(out).toEqual({ postId: 'p_pub_url~v2.123', publishId: 'p_pub_url~v2.123', processing: true })
    expect(isTikTokPublishId('p_pub_url~v2.123')).toBe(true)
  })

  it('puts a domain TikTok does not accept on our side, never on the connection', async () => {
    initAnswer = { ok: false, status: 403, body: { error: { code: 'url_ownership_unverified', message: 'verify' } } }
    const error = (await publishToTikTok(ACCOUNT, post(addPngs(2))).catch((e: unknown) => e)) as Error
    const parsed = parsePlatformError(error, 'tiktok')
    expect(failureKind('tiktok', parsed)).toBe('ours')
    expect(parsed.actionableAdvice).not.toMatch(/reconnect/i)
  })
})

describe('what stops a photo post before TikTok is called', () => {
  const refusal = async (p: ScheduledPost) => {
    const error = await publishToTikTok(ACCOUNT, p).catch((e: unknown) => e)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isPreflightRejection(error)).toBe(true)
    return (error as Error).message
  }

  it('more than 35 photos', async () => {
    const paths = addPngs(36)
    expect(await refusal(post(paths))).toContain('35')
  })

  it('photos and a video together', async () => {
    const paths = addPngs(1)
    mockFiles.set('media/clip.mp4', { bytes: Buffer.from('v'), contentType: 'video/mp4' })
    expect(await refusal(post([...paths, 'media/clip.mp4']))).toContain('not both')
  })

  it('a photo deleted since', async () => {
    const paths = addPngs(3)
    mockFiles.delete(paths[1])
    await refusal(post(paths))
  })

  it('a file that is not an image inside, by name', async () => {
    const paths = addPngs(3)
    mockFiles.set(paths[1], { bytes: Buffer.from('not an image'), contentType: 'image/png' })
    expect(await refusal(post(paths))).toContain('file 2 of 3 "slide-2.png"')
  })
})

describe('the photo links', () => {
  const PATH = 'temp/processed/tiktok/batch/1.jpg'
  const sign = (payload: string) => {
    const key = createHash('sha256').update('tiktok-photo:test-secret').digest()
    return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}.jpg`
  }

  it('name one copy until they expire', () => {
    const now = Date.now()
    const token = tokenOf(tiktokPhotoLink(PATH, now))
    expect(verifyTikTokPhotoToken(token, now)).toBe(PATH)
    expect(verifyTikTokPhotoToken(token, now + (PHOTO_LINK_TTL_SECONDS + 2) * 1000)).toBeNull()
  })

  it('never reach outside the copies, signed or not', () => {
    expect(() => tiktokPhotoLink('workspaces/ws1/private.jpg')).toThrow()
    expect(() => tiktokPhotoLink('temp/processed/tiktok/../../secret.jpg')).toThrow()
    const other = Buffer.from(JSON.stringify({ p: 'workspaces/ws1/private.jpg', e: Date.now() })).toString('base64url')
    expect(verifyTikTokPhotoToken(sign(other))).toBeNull()
  })

  it('answer 404 when tampered with, or when the copy is gone', async () => {
    const token = tokenOf(tiktokPhotoLink(PATH))
    for (const t of [`x${token}`, 'nonsense', token]) {
      expect((await GET({} as never, { params: Promise.resolve({ token: t }) })).status).toBe(404)
    }
  })
})
