const file = {
  exists: jest.fn(async () => [true]),
  getMetadata: jest.fn(async () => [{ contentType: 'image/jpeg', size: '0' }]),
  download: jest.fn(async () => [Buffer.from('img')]),
  getSignedUrl: jest.fn(async (_options: { expires: number }) => ['https://signed.example.com/file']),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc: jest.fn(() => ({ update: jest.fn() })) })) })),
  getAdminStorage: jest.fn(() => ({ bucket: () => ({ name: 'bucket', file: () => file }) })),
}))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptAndUploadForPlatform: jest.fn(async () => ({ wasProcessed: false })),
}))
jest.mock('@/lib/platforms/instagram/token', () => ({
  isInstagramTokenExpired: jest.fn(() => false),
  refreshInstagramToken: jest.fn(),
}))

import { publishToInstagram } from '@/lib/platforms/instagram/publisher'
import {
  INSTAGRAM_MEDIA_DOWNLOAD_ADVICE,
  isInstagramMediaDownloadFailure,
  parsePlatformError,
  wasRecognised,
} from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * Instagram answers a file it could not download with a `message` about the
 * media type. The publisher asks again while creating the container, before
 * anything is published, and a final refusal names the download.
 */
const DOWNLOAD_FAILED = JSON.stringify({
  error: {
    message: 'Only photo or video can be accepted as media type.',
    type: 'OAuthException',
    code: 9004,
    error_subcode: 2207052,
    is_transient: false,
    error_user_title: 'Media download has failed.',
    error_user_msg: 'The media could not be fetched from this URI.',
    fbtrace_id: 'AbC',
  },
})
const ASPECT_RATIO = '{"error":{"message":"The aspect ratio is not supported.","type":"OAuthException","code":36003}}'

describe('a media download failure', () => {
  it('is recognised, names the download and asks to publish again', () => {
    const parsed = parsePlatformError(new Error(`Instagram API error (400): ${DOWNLOAD_FAILED}`), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toBe(INSTAGRAM_MEDIA_DOWNLOAD_ADVICE)
    expect(parsed.actionableAdvice).toContain('could not download')
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('keeps its kind when the stored message was clipped before the code', () => {
    expect(
      failureKind('instagram', {
        statusCode: 400,
        errorMessage: 'Instagram API error (400): {"error":{"message":"Only photo...',
        actionableAdvice: INSTAGRAM_MEDIA_DOWNLOAD_ADVICE,
      }),
    ).toBe('retry')
  })

  it('matches either code, and no other refusal', () => {
    expect(isInstagramMediaDownloadFailure('{"error":{"code":9004}}')).toBe(true)
    expect(isInstagramMediaDownloadFailure('{"error":{"code":100,"error_subcode":2207052}}')).toBe(true)
    expect(isInstagramMediaDownloadFailure(ASPECT_RATIO)).toBe(false)
    expect(isInstagramMediaDownloadFailure('{"error":{"code":9007,"error_subcode":2207027}}')).toBe(false)
  })
})

describe('the publisher when Instagram cannot download the file', () => {
  const storageUrl = (name: string) =>
    `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`media/ws/${name}`)}?alt=media&token=t`
  const account = { id: 'acc-ig', accountId: '1789', accountName: 'shop', platform: 'instagram', accessToken: 'tok' } as unknown as SocialAccount
  const post = (media: string[]) =>
    ({
      id: 'p1',
      accountId: 'acc-ig',
      platform: 'instagram',
      content: { text: 'Photo', mediaUrls: media.map(storageUrl) },
    }) as unknown as ScheduledPost

  /** Refusals by container request, in order; null, or past the end, is a container. */
  let refusals: Array<string | null>
  let requests: number
  let published: string[]
  let publishRefusal: string | null
  let waits: number[]

  beforeEach(() => {
    refusals = []
    requests = 0
    published = []
    publishRefusal = null
    waits = []
    jest.spyOn(console, 'log').mockImplementation(() => {})
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms: number) => {
      waits.push(ms)
      fn()
      return 0
    }) as unknown as typeof setTimeout)
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/media') && init?.method === 'POST') {
        const refusal = refusals[requests++]
        return refusal ? new Response(refusal, { status: 400 }) : Response.json({ id: `c${requests}` })
      }
      if (url.endsWith('/media_publish')) {
        published.push(JSON.parse(String(init?.body)).creation_id)
        return publishRefusal ? new Response(publishRefusal, { status: 400 }) : Response.json({ id: 'ig-post-1' })
      }
      if (url.includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' })
      if (url.includes('fields=permalink')) return Response.json({ permalink: 'https://www.instagram.com/p/abc/' })
      throw new Error(`unexpected fetch ${url}`)
    }) as unknown as typeof fetch
  })

  afterEach(() => jest.restoreAllMocks())

  it('asks again after a pause and publishes once', async () => {
    refusals = [DOWNLOAD_FAILED, DOWNLOAD_FAILED]
    await expect(publishToInstagram(account, post(['a.jpg']))).resolves.toMatchObject({ postId: 'ig-post-1' })
    expect(requests).toBe(3)
    expect(waits.slice(0, 2)).toEqual([5_000, 15_000])
    expect(published).toEqual(['c3'])
  })

  it('stops after three more tries, publishes nothing and names the download', async () => {
    refusals = Array(10).fill(DOWNLOAD_FAILED)
    const error = await publishToInstagram(account, post(['a.jpg'])).then(() => null, (e: unknown) => e)
    expect(requests).toBe(4)
    expect(waits).toEqual([5_000, 15_000, 30_000])
    expect(published).toEqual([])
    expect(parsePlatformError(error, 'instagram').actionableAdvice).toBe(INSTAGRAM_MEDIA_DOWNLOAD_ADVICE)
  })

  it('does not ask again for another refusal', async () => {
    refusals = [ASPECT_RATIO]
    await expect(publishToInstagram(account, post(['a.jpg']))).rejects.toThrow('36003')
    expect(requests).toBe(1)
    expect(published).toEqual([])
  })

  it('never repeats the publish call, whatever it answers', async () => {
    publishRefusal = DOWNLOAD_FAILED
    await expect(publishToInstagram(account, post(['a.jpg']))).rejects.toThrow('Instagram publish error (400)')
    expect(requests).toBe(1)
    expect(published).toEqual(['c1'])
  })

  it('asks again for the carousel item that failed, not the whole carousel', async () => {
    refusals = [null, DOWNLOAD_FAILED]
    await publishToInstagram(account, post(['a.jpg', 'b.jpg']))
    // a, b refused, b again, the carousel itself.
    expect(requests).toBe(4)
    expect(published).toEqual(['c4'])
  })

  it('shares the pauses across a carousel', async () => {
    refusals = [DOWNLOAD_FAILED, DOWNLOAD_FAILED, null, DOWNLOAD_FAILED, DOWNLOAD_FAILED]
    await expect(publishToInstagram(account, post(['a.jpg', 'b.jpg']))).rejects.toThrow('2207052')
    expect(requests).toBe(5)
    expect(published).toEqual([])
  })

  it('signs the URL at publish time, for far longer than the pauses', async () => {
    file.getSignedUrl.mockClear()
    const before = Date.now()
    await publishToInstagram(account, post(['a.jpg']))
    expect(file.getSignedUrl).toHaveBeenCalledTimes(1)
    expect(file.getSignedUrl.mock.calls[0][0].expires).toBeGreaterThanOrEqual(before + 2 * 60 * 60 * 1000)
  })
})
