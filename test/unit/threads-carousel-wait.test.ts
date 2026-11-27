/**
 * A Threads carousel waits for its items' own status, not a fixed pause (#3490).
 *
 * The publisher slept 10 s after each image item (15 s per video), one after
 * another, then 15 s (20 s) more before creating the carousel: an 8-image
 * carousel spent 95 s asleep, and took about two minutes to publish. Now the
 * items are created in order and their status polled together, each with a
 * ceiling no shorter than the old pause.
 */
const bucket = {
  name: 'bkt',
  file: () => ({
    exists: async () => [true],
    download: async () => [Buffer.from('bytes')],
    getMetadata: async () => [{ contentType: 'image/jpeg' }],
    makePublic: async () => undefined,
  }),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({ bucket: () => bucket }),
}))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: jest.fn() } }))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptAndUploadForPlatform: async (path: string) => ({ wasProcessed: true, url: `https://cdn.test/${path}` }),
}))

import { publishToThreads } from '@/lib/platforms/threads/publisher'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(`workspaces/ws/media/${name}`)}?alt=media&token=t`

const account = { id: 'acc1', accountId: 'th-1', accountName: 'cafe', accessToken: 'tok' } as unknown as SocialAccount
const post = (names: string[]) =>
  ({ id: 'p1', content: { text: 'Morning pour', mediaUrls: names.map(storageUrl) } }) as unknown as ScheduledPost

/** Everything the publisher did, in order, on a clock only its own sleeps move. */
let log: string[]
let sleeps: number[]
let now: number
/** How many status reads of a container answer IN_PROGRESS before FINISHED (Infinity: never ready). */
let pendingReads: Record<string, number>

beforeEach(() => {
  log = []
  sleeps = []
  now = 0
  pendingReads = {}
  let items = 0
  jest.spyOn(Date, 'now').mockImplementation(() => now)
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
    sleeps.push(ms ?? 0)
    now += ms ?? 0
    fn()
    return 0
  }) as unknown as typeof setTimeout)
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  global.fetch = jest.fn(async (input: unknown, init?: { body?: unknown }) => {
    const url = String(input)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const reply = (json: unknown) => ({ ok: true, status: 200, json: async () => json, text: async () => '' })
    if (url.endsWith('/th-1/threads') && body?.is_carousel_item) {
      const id = `item-${++items}`
      log.push(`create ${id}`)
      return reply({ id })
    }
    if (url.endsWith('/th-1/threads') && body?.media_type === 'CAROUSEL') {
      log.push(`carousel ${body.children} at ${now}`)
      return reply({ id: 'carousel' })
    }
    if (url.endsWith('/th-1/threads_publish')) {
      log.push('publish')
      return reply({ id: 'post-1' })
    }
    const status = url.match(/v1\.0\/([^?]+)\?fields=status/)
    if (status) {
      const id = status[1]
      const left = pendingReads[id] ?? 0
      pendingReads[id] = left - 1
      const value = left > 0 ? 'IN_PROGRESS' : 'FINISHED'
      log.push(`status ${id} ${value}`)
      return reply({ status: value })
    }
    return reply({ shortcode: 'abc' })
  }) as unknown as typeof fetch
})

afterEach(() => jest.restoreAllMocks())

const carouselLine = () => log.find((l) => l.startsWith('carousel '))!

describe('a Threads carousel', () => {
  it('with items Threads already has ready, creates the carousel with no fixed wait', async () => {
    const names = ['1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg', '7.jpg', '8.jpg']
    await expect(publishToThreads(account, post(names))).resolves.toMatchObject({ postId: 'post-1' })
    expect(carouselLine()).toBe('carousel item-1,item-2,item-3,item-4,item-5,item-6,item-7,item-8 at 0')
    // Only the short pause before reading the shortcode is left.
    expect(sleeps).toEqual([2000])
  })

  it('keeps the items in the order they were attached', async () => {
    await publishToThreads(account, post(['a.jpg', 'b.mp4', 'c.jpg']))
    expect(log.filter((l) => l.startsWith('create '))).toEqual(['create item-1', 'create item-2', 'create item-3'])
    expect(carouselLine()).toMatch(/^carousel item-1,item-2,item-3 /)
  })

  it('waits for a slow item before creating the carousel', async () => {
    pendingReads['item-2'] = 3
    await publishToThreads(account, post(['a.jpg', 'b.jpg', 'c.jpg']))
    const ready = log.indexOf('status item-2 FINISHED')
    expect(ready).toBeGreaterThan(-1)
    expect(log.indexOf(carouselLine())).toBeGreaterThan(ready)
    expect(log.filter((l) => l === 'status item-2 IN_PROGRESS')).toHaveLength(3)
  })

  it('waits for an image item that never says ready no shorter than the old 25 s pause, then tries anyway', async () => {
    pendingReads['item-1'] = Infinity
    await publishToThreads(account, post(['a.jpg', 'b.jpg']))
    expect(carouselLine()).toBe('carousel item-1,item-2 at 25000')
    expect(log).toContain('publish')
  })

  it('gives a video item a longer ceiling', async () => {
    pendingReads['item-2'] = Infinity
    await publishToThreads(account, post(['a.jpg', 'b.mp4']))
    expect(carouselLine()).toBe('carousel item-1,item-2 at 60000')
  })

  it('names an item Threads failed, and leaves the refusal to the carousel create', async () => {
    const warn = console.warn as jest.Mock
    const realFetch = global.fetch as jest.Mock
    global.fetch = jest.fn(async (input: unknown, init?: unknown) =>
      String(input).includes('item-2?fields=status')
        ? { ok: true, status: 200, json: async () => ({ status: 'ERROR' }), text: async () => '' }
        : realFetch(input, init),
    ) as unknown as typeof fetch
    await publishToThreads(account, post(['a.jpg', 'b.jpg']))
    expect(warn).toHaveBeenCalledWith('[threads] carousel item 2/2 (image) is ERROR', { containerId: 'item-2' })
    expect(carouselLine()).toBe('carousel item-1,item-2 at 0')
  })
})
