/**
 * What `publishToGoogleBusiness` sends: one STANDARD local post on the
 * location's v4 path, the photo as a URL Google fetches, and the post's
 * resource name back as the id that delete takes. And the token refresh every
 * call goes through.
 */
const files: Record<string, { buffer: Buffer; contentType: string }> = {}
const accountUpdates: Array<Record<string, unknown>> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ update: async (d: Record<string, unknown>) => void accountUpdates.push(d) }) }),
  }),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [path in files],
        download: async () => [files[path].buffer],
        getMetadata: async () => [{ contentType: files[path].contentType, size: String(files[path].buffer.length) }],
      }),
    }),
  }),
}))
const adapt = jest.fn(async (): Promise<{ url: string; wasProcessed: boolean; belowMinSize?: boolean }> => ({ url: '', wasProcessed: false }))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptAndUploadForPlatform: (...a: unknown[]) => adapt(...(a as [])),
}))

import type { ScheduledPost, SocialAccount } from '@/types/database'
import { publishToGoogleBusiness } from '@/lib/platforms/google-business/publisher'
import { deleteFromGoogleBusiness } from '@/lib/platforms/google-business/deleter'
import { isPreflightRejection, parsePlatformError } from '@/lib/platforms/common/error-parser'

const POSTS_URL = 'https://mybusiness.googleapis.com/v4/accounts/1/locations/10/localPosts'
const POST_NAME = 'accounts/1/locations/10/localPosts/555'

const baseAccount = (): SocialAccount =>
  ({
    id: 'acc1',
    workspaceId: 'ws',
    ownerId: 'u',
    platform: 'google_business',
    accountId: '10',
    accountName: 'Cafe One',
    accountHandle: '1 Main St, Madrid',
    googleBusinessAccountName: 'accounts/1',
    googleBusinessLanguageCode: 'es',
    accessToken: 'at',
    refreshToken: 'rt',
    // Issued just now: no refresh due.
    lastSyncAt: new Date(),
    isActive: true,
    connectedAt: new Date(),
  }) as SocialAccount

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`

function post(text: string, mediaUrls: string[] = []): ScheduledPost {
  return { id: 'p1', content: { text, mediaUrls } } as unknown as ScheduledPost
}

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const sent = () => JSON.parse(String(fetchMock.mock.calls.find(([u]) => String(u) === POSTS_URL)![1].body))

beforeEach(() => {
  for (const key of Object.keys(files)) delete files[key]
  accountUpdates.length = 0
  adapt.mockClear()
  process.env.GOOGLE_BUSINESS_CLIENT_ID = 'gbp-client'
  process.env.GOOGLE_BUSINESS_CLIENT_SECRET = 'gbp-secret'
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    if (url === POSTS_URL) {
      return json({ name: POST_NAME, searchUrl: 'https://local.google.com/place?id=1&use=posts&lpsid=555', state: 'LIVE' })
    }
    if (url === `https://mybusiness.googleapis.com/v4/${POST_NAME}` && init?.method === 'DELETE') return json({})
    throw new Error(`unexpected fetch ${url}`)
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('publishToGoogleBusiness', () => {
  it('posts a STANDARD update in the location\'s language and returns its name and searchUrl', async () => {
    const result = await publishToGoogleBusiness(baseAccount(), post('Open late on Fridays.'))
    expect(sent()).toEqual({ languageCode: 'es', summary: 'Open late on Fridays.', topicType: 'STANDARD' })
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer at')
    expect(result).toEqual({ postId: POST_NAME, publishedUrl: 'https://local.google.com/place?id=1&use=posts&lpsid=555' })
  })

  it('sends the call-to-action button with its link', async () => {
    const withButton = { ...post('Book a table for Friday.'), platformMetadata: { acc1: { callToAction: 'book', callToActionUrl: 'https://cafe.example/book' } } } as unknown as ScheduledPost
    await publishToGoogleBusiness(baseAccount(), withButton)
    expect(sent().callToAction).toEqual({ actionType: 'BOOK', url: 'https://cafe.example/book' })
  })

  it('sends a Call button without a link', async () => {
    const withButton = { ...post('Call us.'), platformMetadata: { acc1: { callToAction: 'call', callToActionUrl: 'https://ignored.example' } } } as unknown as ScheduledPost
    await publishToGoogleBusiness(baseAccount(), withButton)
    expect(sent().callToAction).toEqual({ actionType: 'CALL' })
  })

  it('refuses a button with no link before calling Google', async () => {
    const withButton = { ...post('Order now.'), platformMetadata: { acc1: { callToAction: 'order' } } } as unknown as ScheduledPost
    const error = await publishToGoogleBusiness(baseAccount(), withButton).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends one photo as a URL Google can fetch', async () => {
    files['ws/media/terrace.jpg'] = { buffer: Buffer.alloc(40_000), contentType: 'image/jpeg' }
    await publishToGoogleBusiness(baseAccount(), post('The terrace is open.', [storageUrl('ws/media/terrace.jpg')]))
    expect(sent().media).toEqual([{ mediaFormat: 'PHOTO', sourceUrl: storageUrl('ws/media/terrace.jpg') }])
    expect(adapt).toHaveBeenCalledWith('ws/media/terrace.jpg', 'google_business', 'image/jpeg', expect.any(Buffer), { minSizeBytes: 10 * 1024 })
  })

  it('sends the re-encoded copy when the photo needed one', async () => {
    files['ws/media/big.webp'] = { buffer: Buffer.alloc(40_000), contentType: 'image/webp' }
    adapt.mockResolvedValueOnce({ url: 'https://storage.googleapis.com/b/temp/processed/google_business/1.jpg', wasProcessed: true } as never)
    await publishToGoogleBusiness(baseAccount(), post('New menu.', [storageUrl('ws/media/big.webp')]))
    expect(sent().media[0].sourceUrl).toBe('https://storage.googleapis.com/b/temp/processed/google_business/1.jpg')
  })

  it('sends a photo under 10 KB once the re-encode lifts it over the floor', async () => {
    files['ws/media/logo.png'] = { buffer: Buffer.alloc(4_500), contentType: 'image/png' }
    adapt.mockResolvedValueOnce({ url: 'https://storage.googleapis.com/b/temp/processed/google_business/2.jpg', wasProcessed: true })
    await publishToGoogleBusiness(baseAccount(), post('New logo.', [storageUrl('ws/media/logo.png')]))
    expect(sent().media[0].sourceUrl).toBe('https://storage.googleapis.com/b/temp/processed/google_business/2.jpg')
  })

  it('refuses a photo under 10 KB that no re-encode can lift, before calling Google', async () => {
    files['ws/media/logo.png'] = { buffer: Buffer.alloc(4_500), contentType: 'image/png' }
    adapt.mockResolvedValueOnce({ url: '', wasProcessed: false, belowMinSize: true })
    const error = await publishToGoogleBusiness(baseAccount(), post('New logo.', [storageUrl('ws/media/logo.png')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(error.message).toBe('Google Business Profile needs a photo between 10 KB and 5 MB. This one is 4.39 KB. Use a larger photo.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a photo under 10 KB when the re-encode itself failed', async () => {
    files['ws/media/logo.png'] = { buffer: Buffer.alloc(4_500), contentType: 'image/png' }
    adapt.mockRejectedValueOnce(new Error('sharp exploded'))
    const error = await publishToGoogleBusiness(baseAccount(), post('New logo.', [storageUrl('ws/media/logo.png')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('points a Google 500 on a photo post at the photo, and keeps it retryable', async () => {
    files['ws/media/terrace.jpg'] = { buffer: Buffer.alloc(40_000), contentType: 'image/jpeg' }
    fetchMock.mockImplementation(async () =>
      json({ error: { code: 500, status: 'INTERNAL', message: 'Internal error encountered.' } }, 500)
    )
    const error = await publishToGoogleBusiness(baseAccount(), post('Hi', [storageUrl('ws/media/terrace.jpg')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(false)
    const parsed = parsePlatformError(error, 'google_business')
    expect(parsed.statusCode).toBe(500)
    expect(parsed.actionableAdvice).toContain('photo')
  })

  it('leaves a Google 500 on a text-only post unexplained', async () => {
    fetchMock.mockImplementation(async () =>
      json({ error: { code: 500, status: 'INTERNAL', message: 'Internal error encountered.' } }, 500)
    )
    const error = await publishToGoogleBusiness(baseAccount(), post('Hi')).catch((e) => e)
    expect(parsePlatformError(error, 'google_business').actionableAdvice).not.toContain('photo')
  })

  it('falls back to English when the location has no language stored', async () => {
    await publishToGoogleBusiness({ ...baseAccount(), googleBusinessLanguageCode: undefined }, post('Hello.'))
    expect(sent().languageCode).toBe('en')
  })

  it.each([
    ['a video', 'Hi', ['ws/media/clip.mp4']],
    ['two photos', 'Hi', ['ws/media/a.jpg', 'ws/media/b.jpg']],
    ['no text', '', []],
    ['text over 1500 characters', 'x'.repeat(1501), []],
  ])('refuses %s before calling Google', async (_label, text, paths) => {
    for (const p of paths) files[p] = { buffer: Buffer.from('x'), contentType: 'image/jpeg' }
    const error = await publishToGoogleBusiness(baseAccount(), post(text, paths.map(storageUrl))).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refreshes a token issued over 45 minutes ago before posting', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'fresh', expires_in: 3599 })
      if (url === POSTS_URL) return json({ name: POST_NAME })
      throw new Error(`unexpected fetch ${url}`)
    })
    const account = { ...baseAccount(), lastSyncAt: new Date(Date.now() - 50 * 60 * 1000) }
    await publishToGoogleBusiness(account, post('Hi'))
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer fresh')
    expect(accountUpdates[0]).toMatchObject({ accessToken: 'fresh' })
  })

  it('retries once with a fresh token when Google answers 401', async () => {
    let posts = 0
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'fresh' })
      if (url === POSTS_URL) {
        posts += 1
        return posts === 1
          ? json({ error: { code: 401, status: 'UNAUTHENTICATED', message: 'Request had invalid authentication credentials.' } }, 401)
          : json({ name: POST_NAME })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    expect((await publishToGoogleBusiness(baseAccount(), post('Hi'))).postId).toBe(POST_NAME)
    expect(posts).toBe(2)
  })

  it('reads a revoked grant as a reconnect, with the advice named for Google Business Profile', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = String(input)
      if (url === 'https://oauth2.googleapis.com/token') return json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400)
      return json({ error: { code: 401, status: 'UNAUTHENTICATED', message: 'bad' } }, 401)
    })
    const error = await publishToGoogleBusiness(baseAccount(), post('Hi')).catch((e) => e)
    const parsed = parsePlatformError(error, 'google_business')
    expect(parsed.statusCode).toBe(401)
    expect(parsed.actionableAdvice).toContain('Reconnect Google Business Profile')
  })

  it('explains an unverified location instead of blaming the content', async () => {
    fetchMock.mockImplementation(async () =>
      json({ error: { code: 400, status: 'FAILED_PRECONDITION', message: 'Precondition check failed.' } }, 400)
    )
    const error = await publishToGoogleBusiness(baseAccount(), post('Hi')).catch((e) => e)
    expect(parsePlatformError(error, 'google_business').actionableAdvice).toContain('not verified')
  })
})

describe('deleteFromGoogleBusiness', () => {
  it('deletes the post by its resource name', async () => {
    await deleteFromGoogleBusiness(baseAccount(), POST_NAME)
    expect(fetchMock).toHaveBeenCalledWith(`https://mybusiness.googleapis.com/v4/${POST_NAME}`, expect.objectContaining({ method: 'DELETE' }))
  })

  it('counts a post already gone on Google as deleted', async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: 404, status: 'NOT_FOUND', message: 'gone' } }, 404))
    await expect(deleteFromGoogleBusiness(baseAccount(), POST_NAME)).resolves.toBeUndefined()
  })

  it('refuses an id that is not a post name, without a request', async () => {
    await expect(deleteFromGoogleBusiness(baseAccount(), '../../accounts')).rejects.toThrow('(400)')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
