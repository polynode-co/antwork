/**
 * An animated GIF on X goes through the chunked upload as `tweet_gif` and the
 * post waits for X's processing to succeed. Sent through the simple upload as
 * `tweet_image`, X hands back a media id and then refuses the post with "Your
 * media IDs are invalid". When X refuses a GIF anyway, the advice names it.
 */
type StoredFile = { contentType: string; bytes: string }
const files: Record<string, StoredFile> = {}
const bucket = {
  name: 'bkt',
  file: (path: string) => ({
    exists: async () => [Boolean(files[path])],
    download: async () => [Buffer.from(files[path].bytes)],
    getMetadata: async () => [{ contentType: files[path].contentType, size: String(files[path].bytes.length) }],
  }),
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminStorage: () => ({ bucket: () => bucket }) }))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptImageForPlatform: async (buffer: Buffer, _p: string, contentType: string) => ({ buffer, contentType, wasProcessed: false }),
}))
jest.mock('@/lib/platforms/x/token', () => ({ refreshXToken: jest.fn(), isXTokenExpired: () => false }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
// Frames are read with sharp: the fake file's bytes say how many it has.
jest.mock('sharp', () => (buffer: Buffer) => ({
  metadata: async () => ({ pages: buffer.toString().startsWith('animated') ? 12 : 1 }),
}))

import { publishToX } from '@/lib/platforms/x/publisher'
import { isPreflightRejection, parsePlatformError } from '@/lib/platforms/common/error-parser'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const account = { id: 'acc1', platform: 'x', accountId: 'x-user', accountName: 'cafe', accessToken: 'tok' } as SocialAccount
const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(`workspaces/ws/media/${name}`)}?alt=media&token=t`
const post = (names: string[]) =>
  ({ id: 'p1', platform: 'x', accountId: 'acc1', content: { text: 'Morning pour', mediaUrls: names.map(storageUrl) } }) as unknown as ScheduledPost

const reply = (status: number, json: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: '',
  headers: { get: () => null },
  json: async () => json,
  text: async () => (typeof json === 'string' ? json : JSON.stringify(json)),
})

type Call = { url: string; init?: RequestInit }
let calls: Call[]

function fakeX(opts: { processing?: 'succeeded' | 'failed'; tweet?: ReturnType<typeof reply> } = {}) {
  calls = []
  global.fetch = jest.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    if (url.endsWith('/2/media/upload/initialize')) return reply(200, { data: { id: 'gif-1' } })
    if (url.includes('/append')) return reply(200, {})
    if (url.includes('/finalize')) {
      return reply(200, { data: { id: 'gif-1', processing_info: { state: 'pending', check_after_secs: 1 } } })
    }
    if (url.includes('command=STATUS')) {
      const state = opts.processing ?? 'succeeded'
      return reply(200, { data: { processing_info: { state, ...(state === 'failed' && { error: { message: 'Unsupported GIF' } }) } } })
    }
    if (url === 'https://api.x.com/2/media/upload') return reply(200, { data: { id: 'img-1' } })
    if (url === 'https://api.x.com/2/tweets') return opts.tweet ?? reply(201, { data: { id: 'tweet-1' } })
    return reply(200, {})
  }) as unknown as typeof fetch
}

const bodyOf = (call: Call) => (typeof call.init?.body === 'string' ? JSON.parse(call.init.body) : {})
const tweetCalls = () => calls.filter((c) => c.url === 'https://api.x.com/2/tweets')

beforeEach(() => {
  for (const k of Object.keys(files)) delete files[k]
  files['workspaces/ws/media/loop.gif'] = { contentType: 'image/gif', bytes: 'animated-gif-bytes' }
  files['workspaces/ws/media/still.gif'] = { contentType: 'image/gif', bytes: 'still-gif-bytes' }
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as unknown as typeof setTimeout)
})
afterEach(() => jest.restoreAllMocks())

describe('an animated GIF on X', () => {
  it('uploads as tweet_gif in chunks and posts once processing succeeded', async () => {
    fakeX()
    await expect(publishToX(account, post(['loop.gif']))).resolves.toMatchObject({ postId: 'tweet-1' })

    const init = calls.find((c) => c.url.endsWith('/initialize'))!
    expect(bodyOf(init)).toMatchObject({ media_type: 'image/gif', media_category: 'tweet_gif' })
    expect(calls.some((c) => c.url === 'https://api.x.com/2/media/upload')).toBe(false)

    const urls = calls.map((c) => c.url)
    const statusAt = urls.findIndex((u) => u.includes('command=STATUS'))
    const tweetAt = urls.indexOf('https://api.x.com/2/tweets')
    expect(statusAt).toBeGreaterThan(-1)
    expect(tweetAt).toBeGreaterThan(statusAt)
    expect(bodyOf(tweetCalls()[0]).media.media_ids).toEqual(['gif-1'])
  })

  it('fails for good, naming the GIF, when X cannot process it', async () => {
    fakeX({ processing: 'failed' })
    const error = await publishToX(account, post(['loop.gif'])).then(() => null, (e: unknown) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect((error as Error).message).toContain('"loop.gif"')
    expect((error as Error).message).toContain('animated GIF')
    expect(tweetCalls()).toHaveLength(0)
  })

  it('names the GIF when X refuses the post with "Your media IDs are invalid"', async () => {
    fakeX({
      tweet: reply(400, { errors: [{ parameters: { 'media.media_ids': ['gif-1'] }, message: 'Your media IDs are invalid.' }] }),
    })
    const error = await publishToX(account, post(['loop.gif'])).then(() => null, (e: unknown) => e)
    const parsed = parsePlatformError(error, 'x')
    expect(parsed.statusCode).toBe(400)
    expect(parsed.actionableAdvice).toContain('X refused the file "loop.gif"')
    expect(parsed.actionableAdvice).not.toContain('issue with your media files')
  })
})

describe('a one-frame GIF on X', () => {
  it('keeps the simple image upload', async () => {
    fakeX()
    await expect(publishToX(account, post(['still.gif']))).resolves.toMatchObject({ postId: 'tweet-1' })
    expect(calls.some((c) => c.url.endsWith('/initialize'))).toBe(false)
    expect(bodyOf(tweetCalls()[0]).media.media_ids).toEqual(['img-1'])
  })
})
