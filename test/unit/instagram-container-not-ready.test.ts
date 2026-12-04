const file = {
  exists: jest.fn(async () => [true]),
  getMetadata: jest.fn(async () => [{ contentType: 'video/mp4', size: '0' }]),
  download: jest.fn(async () => [Buffer.from('vid')]),
  getSignedUrl: jest.fn(async () => ['https://signed.example.com/file']),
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

import { readFileSync } from 'fs'
import { join } from 'path'
import { publishToInstagram } from '@/lib/platforms/instagram/publisher'
import { isPreflightRejection, parsePlatformError, wasRecognised, isInstagramContainerNotReady } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * A video still `IN_PROGRESS` when the publisher's 5-minute wait ran out was
 * published anyway; Instagram answered 9007 / 2207027 ("Media ID is not
 * available"), and the 400 read as a permanent refusal the user had to fix.
 * Now the container is not published, and either answer is retried.
 */
const MEDIA_NOT_AVAILABLE =
  'Instagram publish error after retry (400): {"error":{"message":"Media ID is not available","type":"OAuthException","code":9007,"error_subcode":2207027,"is_transient":false,"error_user_title":"Media not ready for publishing","error_user_msg":"The media is not ready for publishing, please wait for a moment","fbtrace_id":"AbC"}}'

describe('an Instagram container that is not ready yet', () => {
  it('is recognised, retried and never something to fix', () => {
    for (const message of [MEDIA_NOT_AVAILABLE, 'Instagram container not ready: still IN_PROGRESS after 304s']) {
      expect(isInstagramContainerNotReady(message)).toBe(true)
      const parsed = parsePlatformError(new Error(message), 'instagram')
      expect(wasRecognised(parsed)).toBe(true)
      expect(parsed.actionableAdvice).toContain('tries again automatically')
      expect(failureKind('instagram', parsed)).toBe('retry')
      expect(isPreflightRejection(new Error(message))).toBe(false)
    }
  })

  it('is not treated as a permanent 4xx by the publish route', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
    expect(route).toContain("!(platform === 'instagram' && isInstagramContainerNotReady(publishError.message))")
  })

  it('only matches that subcode or our own wait running out', () => {
    expect(isInstagramContainerNotReady('Instagram publish error (400): {"error":{"code":100,"error_subcode":2207026}}')).toBe(false)
  })
})

describe('the publisher with a container that stays IN_PROGRESS', () => {
  const storageUrl = (name: string) =>
    `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`media/ws/${name}`)}?alt=media&token=t`
  const account = { id: 'acc-ig', accountId: '1789', accountName: 'shop', platform: 'instagram', accessToken: 'tok' } as unknown as SocialAccount
  const post = { id: 'p1', accountId: 'acc-ig', platform: 'instagram', content: { text: 'Clip', mediaUrls: [storageUrl('clip.mp4')] } } as unknown as ScheduledPost

  let status: string
  let publishAnswers: Response[]
  let published: string[]

  beforeEach(() => {
    published = []
    publishAnswers = []
    jest.spyOn(console, 'log').mockImplementation(() => {})
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
    // Every timer fires at once, and the clock moves 10 s per read, so the wait runs out.
    let now = 0
    jest.spyOn(Date, 'now').mockImplementation(() => (now += 10_000))
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn()
      return 0
    }) as unknown as typeof setTimeout)
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/media') && init?.method === 'POST') return Response.json({ id: 'c1' })
      if (url.endsWith('/media_publish')) {
        published.push(JSON.parse(String(init?.body)).creation_id)
        return publishAnswers.shift() ?? Response.json({ id: 'ig-post-1' })
      }
      if (url.includes('fields=status_code')) return Response.json({ status_code: status })
      if (url.includes('fields=permalink')) return Response.json({ permalink: 'https://www.instagram.com/reel/abc/' })
      throw new Error(`unexpected fetch ${url}`)
    }) as unknown as typeof fetch
  })

  afterEach(() => jest.restoreAllMocks())

  it('does not publish it, and fails with an error the route retries', async () => {
    status = 'IN_PROGRESS'
    const error = await publishToInstagram(account, post).then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(isPreflightRejection(error)).toBe(false)
    expect(isInstagramContainerNotReady((error as Error).message)).toBe(true)
    expect(published).toEqual([])
  })

  it('publishes once the container reports FINISHED', async () => {
    status = 'FINISHED'
    await expect(publishToInstagram(account, post)).resolves.toMatchObject({ postId: 'ig-post-1' })
    expect(published).toEqual(['c1'])
  })

  it('a second 2207027 from media_publish is thrown as itself, which the route retries', async () => {
    status = 'FINISHED'
    const notAvailable = MEDIA_NOT_AVAILABLE.slice(MEDIA_NOT_AVAILABLE.indexOf('{'))
    publishAnswers = [new Response(notAvailable, { status: 400 }), new Response(notAvailable, { status: 400 })]
    const error = await publishToInstagram(account, post).then(() => null, (e: unknown) => e)
    expect((error as Error).message).toContain('Instagram publish error after retry (400)')
    expect(isInstagramContainerNotReady((error as Error).message)).toBe(true)
    expect(published).toEqual(['c1', 'c1'])
  })
})
