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
import {
  ContainerProcessingError,
  instagramStatusReason,
  isOutOfSpecProcessingFailure,
  publishToInstagram,
} from '@/lib/platforms/instagram/publisher'
import { isPreflightRejection, parsePlatformError, PreflightRejectionError, wasRecognised } from '@/lib/platforms/common/error-parser'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const publisher = readFileSync(join(process.cwd(), 'src/lib/platforms/instagram/publisher.ts'), 'utf8')

/**
 * A carousel's video container can come back `status_code: ERROR`.
 * The throw sat inside the poll's own try, whose catch logged "continuing to
 * poll", so each attempt polled a dead container for 5 minutes, built the
 * carousel anyway, and got a generic `500 is_transient` from Instagram: every
 * Cloud Task attempt retried, and the post said "Instagram's servers are
 * experiencing issues" when its video needed re-exporting.
 */
describe('an Instagram container in ERROR is a permanent refusal', () => {
  const waitFn = publisher.slice(
    publisher.indexOf('const waitForContainerReady'),
    publisher.indexOf('if (isCarousel)'),
  )

  it('leaves the poll loop instead of throwing inside its catch-all try', () => {
    expect(waitFn).toContain("if (containerStatus === 'ERROR') break;")
    const tryBlock = waitFn.slice(waitFn.indexOf('try {'), waitFn.indexOf('} catch (statusError)'))
    expect(tryBlock).not.toMatch(/throw new /)
  })

  it('throws a refusal after the loop, so the route does not retry', () => {
    const afterLoop = waitFn.slice(waitFn.indexOf("if (containerStatus === 'ERROR') {"))
    expect(afterLoop).toContain('throw new ContainerProcessingError(')
    expect(isPreflightRejection(new ContainerProcessingError(undefined, 'x'))).toBe(true)
  })

  it('which the parser recognises, so no $exception is filed', () => {
    const error = new PreflightRejectionError("Instagram couldn't process this video.")
    expect(isPreflightRejection(error)).toBe(true)
    expect(wasRecognised(parsePlatformError(error, 'instagram'))).toBe(true)
  })
})

describe("Instagram's own reason rides on the refusal", () => {
  it('keeps a status that says something, trimmed', () => {
    expect(instagramStatusReason('Error: Media upload has failed with error code 2207026')).toBe(
      'Error: Media upload has failed with error code 2207026',
    )
    expect(instagramStatusReason('x'.repeat(300))).toHaveLength(200)
  })

  it('drops a bare status code', () => {
    expect(instagramStatusReason('ERROR')).toBeNull()
    expect(instagramStatusReason(undefined)).toBeNull()
    expect(instagramStatusReason('  ')).toBeNull()
  })
})

describe('which processing failures name a file problem', () => {
  it('an unsupported format, size or aspect ratio does', () => {
    expect(isOutOfSpecProcessingFailure('Error: Media upload has failed with error code 2207026')).toBe(true)
    expect(isOutOfSpecProcessingFailure('Error: 2207009')).toBe(true)
  })

  it('a failed upload, or no code at all, does not', () => {
    expect(isOutOfSpecProcessingFailure('Error: Media upload has failed with error code 2207085')).toBe(false)
    expect(isOutOfSpecProcessingFailure('Error')).toBe(false)
    expect(isOutOfSpecProcessingFailure(undefined)).toBe(false)
  })
})

describe('a processing failure that names no file problem gets one new container', () => {
  const storageUrl = (name: string) =>
    `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`media/ws/${name}`)}?alt=media&token=t`
  const account = { id: 'acc-ig', accountId: '1789', accountName: 'shop', platform: 'instagram', accessToken: 'tok' } as unknown as SocialAccount
  const post = (media: string[]) =>
    ({
      id: 'p1',
      accountId: 'acc-ig',
      platform: 'instagram',
      content: { text: 'Clip two', mediaUrls: media.map(storageUrl) },
    }) as unknown as ScheduledPost

  /** Each container's processing outcome, in creation order; FINISHED past the end. */
  let outcomes: Array<{ status_code: string; status?: string }>
  let created: string[]
  let published: string[]

  beforeEach(() => {
    outcomes = []
    created = []
    published = []
    jest.spyOn(console, 'log').mockImplementation(() => {})
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn()
      return 0
    }) as unknown as typeof setTimeout)
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/media') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        created.push(body.media_type)
        return Response.json({ id: `c${created.length}` })
      }
      if (url.endsWith('/media_publish')) {
        published.push(JSON.parse(String(init?.body)).creation_id)
        return Response.json({ id: 'ig-post-1' })
      }
      const status = url.match(/\/c(\d+)\?fields=status_code/)
      if (status) return Response.json(outcomes[Number(status[1]) - 1] ?? { status_code: 'FINISHED' })
      if (url.includes('fields=permalink')) return Response.json({ permalink: 'https://www.instagram.com/reel/abc/' })
      throw new Error(`unexpected fetch ${url}`)
    }) as unknown as typeof fetch
  })

  afterEach(() => jest.restoreAllMocks())

  it('publishes a Reel once when its first container fails and the second finishes', async () => {
    outcomes = [{ status_code: 'ERROR', status: 'Error: Media upload has failed with error code 2207085' }]
    await expect(publishToInstagram(account, post(['clip.mp4']))).resolves.toMatchObject({ postId: 'ig-post-1' })
    expect(created).toEqual(['REELS', 'REELS'])
    expect(published).toEqual(['c2'])
  })

  it('refuses at once when the file is out of spec', async () => {
    outcomes = [{ status_code: 'ERROR', status: 'Error: Media upload has failed with error code 2207026' }]
    const error = await publishToInstagram(account, post(['clip.mp4'])).then(() => null, (e: unknown) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(created).toEqual(['REELS'])
    expect(published).toEqual([])
  })

  it('tries only once more: a second failure is the refusal', async () => {
    outcomes = [{ status_code: 'ERROR' }, { status_code: 'ERROR' }, { status_code: 'FINISHED' }]
    const error = await publishToInstagram(account, post(['clip.mp4'])).then(() => null, (e: unknown) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(created).toEqual(['REELS', 'REELS'])
    expect(published).toEqual([])
  })

  it('makes a new container for the carousel item that failed, not the whole carousel', async () => {
    outcomes = [{ status_code: 'FINISHED' }, { status_code: 'ERROR' }]
    await publishToInstagram(account, post(['a.mp4', 'b.mp4']))
    expect(created).toEqual(['REELS', 'REELS', 'REELS', 'CAROUSEL'])
    expect(published).toEqual(['c4'])
  })
})
