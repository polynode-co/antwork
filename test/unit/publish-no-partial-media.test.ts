/**
 * A post never goes out with some of its attached files missing (#3556).
 *
 * The LinkedIn, Facebook, Threads and X publishers carried on with whatever
 * uploaded and refused only when no file did: on 2026-11-27 a scheduled
 * three-image LinkedIn post went out with two of its images missing after a
 * connect timeout, marked published. Now, for each of them:
 *   - one upload failing on the network posts nothing and fails retryable;
 *   - one file the platform refuses posts nothing and the failure names it;
 *   - all three uploading posts once, with all three.
 * YouTube and Pinterest skipped a file they could not read for the next one;
 * that is covered at the end.
 */
type StoredFile = { contentType: string; existsError?: unknown }
const files: Record<string, StoredFile> = {}
const bucket = {
  name: 'bkt',
  file: (path: string) => ({
    exists: async () => {
      const f = files[path]
      if (f?.existsError) throw f.existsError
      return [Boolean(f)]
    },
    download: async () => [Buffer.from('bytes')],
    getMetadata: async () => [{ contentType: files[path]?.contentType, size: '5' }],
    makePublic: async () => undefined,
  }),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({ bucket: () => bucket }),
}))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: jest.fn() } }))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptImageForPlatform: async (buffer: Buffer, _p: string, contentType: string) => ({ buffer, contentType, wasProcessed: false }),
  adaptAndUploadForPlatform: async (path: string) => ({ wasProcessed: true, url: `https://cdn.test/${path}` }),
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: async () => undefined }))
jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }))
jest.mock('@/lib/platforms/x/token', () => ({ refreshXToken: jest.fn(), isXTokenExpired: () => false }))
jest.mock('@/lib/platforms/youtube/token', () => ({ refreshYouTubeToken: jest.fn(), isYouTubeTokenExpired: () => false }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

import { publishToLinkedIn } from '@/lib/platforms/linkedin/publisher'
import { publishToFacebook } from '@/lib/platforms/facebook/publisher'
import { publishToX } from '@/lib/platforms/x/publisher'
import { publishToThreads } from '@/lib/platforms/threads/publisher'
import { publishToYouTube } from '@/lib/platforms/youtube/publisher'
import { publishToPinterest } from '@/lib/platforms/pinterest/publisher'
import {
  isPreflightRejection,
  MEDIA_DELETED_MESSAGE,
  mediaFileRefusalAdvice,
  parsePlatformError,
  wasRecognised,
} from '@/lib/platforms/common/error-parser'
import {
  isNetworkFailure,
  mediaFileAnswerError,
  mediaFileException,
  mediaFileLabel,
} from '@/lib/platforms/common/media-file-failure'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(`workspaces/ws/media/${name}`)}?alt=media&token=t`

const NAMES = ['a.jpg', 'b.jpg', 'c.jpg']

/** undici's connect timeout, as the 2026-11-27 LinkedIn post met it. */
const connectTimeout = () =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }),
  })

const reply = (status: number, json: unknown = {}, headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: '',
  headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  json: async () => json,
  text: async () => (typeof json === 'string' ? json : JSON.stringify(json)),
  clone() {
    return this
  },
})

/** The publish route's own split: a 4xx in the message, or our refusal, is final. */
function isRetried(error: unknown): boolean {
  if (isPreflightRejection(error)) return false
  const status = parsePlatformError(error, 'any').statusCode
  return status === undefined || status === 429 || status >= 500
}

/** What the second file's upload does in a run. */
type Fault = 'network' | 'refused' | null

/**
 * One platform's fake: `upload` answers one file's upload (n counts from 1),
 * `post` is the request that creates the post, `mediaIn` reads the uploaded
 * ids out of that request's body.
 */
interface Platform {
  name: string
  publish: (account: SocialAccount, post: ScheduledPost) => Promise<unknown>
  account: SocialAccount
  isUpload: (url: string, init?: RequestInit) => boolean
  uploadReply: (n: number) => ReturnType<typeof reply>
  isPost: (url: string, init?: RequestInit) => boolean
  postReply: () => ReturnType<typeof reply>
  /** Every other request this platform makes, answered OK. */
  other: (url: string, init?: RequestInit) => ReturnType<typeof reply>
  mediaIn: (init?: RequestInit) => string[]
}

const json = (init?: RequestInit) => (typeof init?.body === 'string' ? JSON.parse(init.body) : {})

let uploads = 0
const linkedin: Platform = {
  name: 'LinkedIn',
  publish: publishToLinkedIn,
  account: { id: 'acc1', platform: 'linkedin', accountId: 'urn:li:person:abc', accountName: 'cafe', accessToken: 'tok' } as SocialAccount,
  isUpload: (url) => url.startsWith('https://upload.test/'),
  uploadReply: () => reply(201),
  isPost: (url) => url.endsWith('/v2/ugcPosts'),
  postReply: () => reply(201, { id: 'urn:li:share:1' }),
  other: (url) => {
    if (url.includes('registerUpload')) {
      const n = ++uploads
      return reply(200, {
        value: {
          asset: `urn:li:digitalmediaAsset:${n}`,
          uploadMechanism: { 'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': { uploadUrl: `https://upload.test/${n}` } },
        },
      })
    }
    return reply(200)
  },
  mediaIn: (init) =>
    json(init).specificContent['com.linkedin.ugc.ShareContent'].media.map((m: { media: string }) => m.media),
}

const facebook: Platform = {
  name: 'Facebook',
  publish: publishToFacebook,
  account: { id: 'acc1', platform: 'facebook', accountId: 'page-1', accountName: 'cafe', accessToken: 'tok' } as SocialAccount,
  isUpload: (url) => url.endsWith('/page-1/photos'),
  uploadReply: (n) => reply(200, { id: `photo-${n}` }),
  isPost: (url) => url.endsWith('/page-1/feed'),
  postReply: () => reply(200, { id: 'page-1_post-1' }),
  other: () => reply(200, {}),
  mediaIn: (init) => json(init).attached_media.map((m: { media_fbid: string }) => m.media_fbid),
}

const x: Platform = {
  name: 'X',
  publish: publishToX,
  account: { id: 'acc1', platform: 'x', accountId: 'x-user', accountName: 'cafe', accessToken: 'tok' } as SocialAccount,
  isUpload: (url) => url === 'https://api.x.com/2/media/upload',
  uploadReply: (n) => reply(200, { data: { id: `media-${n}` } }),
  isPost: (url) => url === 'https://api.x.com/2/tweets',
  postReply: () => reply(201, { data: { id: 'tweet-1' } }),
  other: () => reply(200, {}),
  mediaIn: (init) => json(init).media.media_ids,
}

const threads: Platform = {
  name: 'Threads',
  publish: publishToThreads,
  account: { id: 'acc1', platform: 'threads', accountId: 'th-1', accountName: 'cafe', accessToken: 'tok' } as SocialAccount,
  isUpload: (url, init) => url.endsWith('/th-1/threads') && json(init).is_carousel_item === 'true',
  uploadReply: (n) => reply(200, { id: `item-${n}` }),
  isPost: (url, init) => url.endsWith('/th-1/threads') && json(init).media_type === 'CAROUSEL',
  postReply: () => reply(200, { id: 'carousel-1' }),
  other: (url) => {
    if (url.includes('fields=status')) return reply(200, { status: 'FINISHED' })
    if (url.endsWith('/threads_publish')) return reply(200, { id: 'post-1' })
    return reply(200, { shortcode: 'abc' })
  },
  mediaIn: (init) => String(json(init).children).split(','),
}

const post = (platform: string, names: string[]) =>
  ({ id: 'p1', platform, accountId: 'acc1', content: { text: 'Morning pour', mediaUrls: names.map(storageUrl) } }) as unknown as ScheduledPost

let postRequests: RequestInit[]

function run(platform: Platform, fault: Fault) {
  uploads = 0
  postRequests = []
  let n = 0
  global.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    if (platform.isPost(url, init)) {
      postRequests.push(init ?? {})
      return platform.postReply()
    }
    if (platform.isUpload(url, init)) {
      const index = ++n
      if (index === 2 && fault === 'network') throw connectTimeout()
      if (index === 2 && fault === 'refused') return reply(400, { error: { message: 'Image could not be processed' } })
      return platform.uploadReply(index)
    }
    return platform.other(url, init)
  }) as unknown as typeof fetch
  return platform.publish(platform.account, post(platform.account.platform, NAMES))
}

beforeEach(() => {
  for (const k of Object.keys(files)) delete files[k]
  for (const name of NAMES) files[`workspaces/ws/media/${name}`] = { contentType: 'image/jpeg' }
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  // No real sleeps: Threads pauses before reading the shortcode.
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as unknown as typeof setTimeout)
})
afterEach(() => jest.restoreAllMocks())

describe.each([linkedin, facebook, x, threads])('$name with three files', (platform) => {
  it('posts nothing and fails retryable when one upload hits a network error', async () => {
    const error = await run(platform, 'network').then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(postRequests).toHaveLength(0)
    expect(isRetried(error)).toBe(true)
    expect((error as Error).message).toContain('file 2 of 3 "b.jpg"')
    expect(wasRecognised(parsePlatformError(error, platform.account.platform))).toBe(true)
  })

  it('posts nothing and names the file when the platform refuses one for good', async () => {
    const error = await run(platform, 'refused').then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(postRequests).toHaveLength(0)
    expect(isRetried(error)).toBe(false)
    const parsed = parsePlatformError(error, platform.account.platform)
    expect(parsed.statusCode).toBe(400)
    expect(parsed.actionableAdvice).toBe(
      `${platform.name} refused file 2 of 3 "b.jpg", so nothing was posted. Check that the file meets ${platform.name}'s requirements, or replace or remove it, then publish again.`,
    )
  })

  it('posts once with all three when every upload goes through', async () => {
    await expect(run(platform, null)).resolves.toBeDefined()
    expect(postRequests).toHaveLength(1)
    expect(platform.mediaIn(postRequests[0])).toHaveLength(3)
  })
})

describe('a file that cannot be read from storage', () => {
  it('on LinkedIn stops the post, retryable on a network error', async () => {
    files['workspaces/ws/media/b.jpg'].existsError = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
    const error = await run(linkedin, null).then(() => null, (e: unknown) => e)
    expect(postRequests).toHaveLength(0)
    expect(isRetried(error)).toBe(true)
    expect((error as Error).message).toBe('LinkedIn did not get file 2 of 3 "b.jpg": the connection failed (ECONNRESET). Nothing was posted.')
  })

  it('deleted from the library stops the post as a refusal', async () => {
    delete files['workspaces/ws/media/c.jpg']
    const error = await run(facebook, null).then(() => null, (e: unknown) => e)
    expect(postRequests).toHaveLength(0)
    expect(isPreflightRejection(error)).toBe(true)
    expect((error as Error).message).toBe(MEDIA_DELETED_MESSAGE)
  })

  it.each([
    ['YouTube', publishToYouTube, 'youtube'],
    ['Pinterest', publishToPinterest, 'pinterest'],
  ] as const)('on %s is never skipped for the next file', async (_name, publish, key) => {
    files['workspaces/ws/media/a.mp4'] = { contentType: 'video/mp4', existsError: connectTimeout() }
    files['workspaces/ws/media/b.mp4'] = { contentType: 'video/mp4' }
    const fetchMock = jest.fn(async () => reply(200, {}))
    global.fetch = fetchMock as unknown as typeof fetch
    const account = { id: 'acc1', platform: key, accountId: 'u1', accountName: 'cafe', accessToken: 'tok' } as SocialAccount
    const error = await publish(account, post(key, ['a.mp4', 'b.mp4'])).then(() => null, (e: unknown) => e)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isRetried(error)).toBe(true)
    expect((error as Error).message).toContain('file 1 of 2 "a.mp4"')
  })
})

describe('media-file-failure', () => {
  it('labels a file by its place and its stored name, without parentheses', () => {
    expect(mediaFileLabel(storageUrl('IMG (123).jpg'), 0, 2)).toBe('file 1 of 2 "IMG 123.jpg"')
    expect(mediaFileLabel(storageUrl('only.png'), 0, 1)).toBe('the file "only.png"')
  })

  it('tells a network failure from an answer', () => {
    expect(isNetworkFailure(connectTimeout())).toBe(true)
    expect(isNetworkFailure(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))).toBe(true)
    // Node's `AggregateError` from `net.connect` trying each address.
    expect(isNetworkFailure(Object.assign(new Error('connect'), { errors: [Object.assign(new Error('x'), { code: 'ETIMEDOUT' })] }))).toBe(true)
    expect(isNetworkFailure(new Error('LinkedIn access token has expired.'))).toBe(false)
  })

  it('retries a timeout, a rate limit, a server error and Meta\'s is_transient, never as a 4xx', () => {
    for (const [status, body] of [[408, ''], [429, ''], [503, ''], [400, '{"error":{"is_transient":true}}']] as const) {
      expect(isRetried(mediaFileAnswerError('Facebook', 'the file', status, body))).toBe(true)
    }
  })

  it('keeps the status and body of a refusal for the route\'s classifiers', () => {
    const error = mediaFileAnswerError('Facebook', 'the file "a.jpg"', 400, '{"error":{"message":"Error validating access token: Session has expired","code":190}}')
    const parsed = parsePlatformError(error, 'facebook')
    expect(parsed.statusCode).toBe(400)
    // A dead session keeps its own advice; the file is not the problem.
    expect(parsed.actionableAdvice).not.toContain('refused the file')
  })

  it('a 401 on an upload is still a reconnect', () => {
    const parsed = parsePlatformError(mediaFileAnswerError('LinkedIn', 'file 1 of 2', 401, 'Unauthorized'), 'linkedin')
    expect(parsed.actionableAdvice).toMatch(/reconnect/i)
  })

  it('passes an exception it cannot explain through unchanged', () => {
    const bug = new Error('Cannot read properties of undefined')
    expect(mediaFileException('X', 'the file', bug)).toBe(bug)
  })

  it('names a PDF page X refused', () => {
    expect(mediaFileRefusalAdvice('X refused file 1 of 2 "deck.pdf", page 3 (400): bad')).toContain('file 1 of 2 "deck.pdf", page 3')
    expect(mediaFileRefusalAdvice('X API error (400): bad')).toBeNull()
  })
})
