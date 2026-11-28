/**
 * `checkUploadMiss`: an AI's upload address expired. Email only when no file
 * arrived and the post is still open without media, once per post.
 */
type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const put = (col: string, id: string, d: Doc) => ((store[col] ??= {})[id] = d)

function docRef(col: string, id: string) {
  return {
    id,
    col,
    get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id] }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (col: string) => ({ doc: (id: string) => docRef(col, id) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (r: ReturnType<typeof docRef>) => r.get(),
        update: (r: ReturnType<typeof docRef>, d: Doc) => void put(r.col, r.id, { ...store[r.col][r.id], ...d }),
      }),
  }),
}))
const enqueue = jest.fn(async () => 'task-1')
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { enqueueUploadMissCheck: (...a: unknown[]) => enqueue(...(a as [])) },
}))
const capture = jest.fn(async () => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...(a as [])) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { checkUploadMiss, queueUploadMissCheck, UPLOAD_MISS_CHECK_DELAY_SECONDS } from '@/lib/media/upload-miss'

const task = { ticketId: 't1', userId: 'u1', workspaceId: 'w1', postIds: ['p1'] }
const draft = (over: Doc = {}): Doc => ({ workspaceId: 'w1', platform: 'instagram', status: 'draft', content: { text: 'hi', mediaUrls: [] }, ...over })

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  capture.mockClear()
  enqueue.mockClear()
})

it('captures media_upload_missed when the address went unused and the draft has no media', async () => {
  put('upload_tickets', 't1', { used: false })
  put('posts', 'p1', draft())
  expect(await checkUploadMiss(task)).toBe('missed')
  expect(capture).toHaveBeenCalledWith(
    'u1',
    'media_upload_missed',
    expect.objectContaining({ post_id: 'p1', workspace_id: 'w1', platform: 'instagram', media_required: true }),
    undefined,
    { surface: 'mcp' }
  )
  expect(store.posts.p1.mediaUploadMissedAt).toBeInstanceOf(Date)
})

it('stays quiet when the upload arrived', async () => {
  put('upload_tickets', 't1', { used: true })
  put('posts', 'p1', draft())
  expect(await checkUploadMiss(task)).toBe('uploaded')
  expect(capture).not.toHaveBeenCalled()
})

it('stays quiet when the post got media another way, even with the ticket already deleted', async () => {
  put('posts', 'p1', draft({ content: { mediaUrls: ['https://x/y.mp4'] } }))
  expect(await checkUploadMiss(task)).toBe('has_media')
  expect(capture).not.toHaveBeenCalled()
})

it('emails once per post across retried addresses', async () => {
  put('posts', 'p1', draft())
  expect(await checkUploadMiss(task)).toBe('missed')
  expect(await checkUploadMiss({ ...task, ticketId: 't2' })).toBe('already_noticed')
  expect(capture).toHaveBeenCalledTimes(1)
})

it('skips sent, deleted and foreign posts', async () => {
  put('posts', 'p1', draft({ status: 'published' }))
  put('posts', 'p2', draft({ deletedAt: new Date() }))
  put('posts', 'p3', draft({ workspaceId: 'other' }))
  expect(await checkUploadMiss({ ...task, postIds: ['p1', 'p2', 'p3', 'gone'] })).toBe('no_posts')
  expect(capture).not.toHaveBeenCalled()
})

it('one event for an address shared by several posts', async () => {
  put('posts', 'p1', draft())
  put('posts', 'p2', draft({ platform: 'tiktok' }))
  expect(await checkUploadMiss({ ...task, postIds: ['p1', 'p2'] })).toBe('missed')
  expect(capture).toHaveBeenCalledTimes(1)
  expect(capture.mock.calls[0]).toEqual(expect.arrayContaining([expect.objectContaining({ posts_missed: 2 })]))
  expect(store.posts.p2.mediaUploadMissedAt).toBeInstanceOf(Date)
})

it('queues the check after the address expires, never for a library-only address, and never throws', async () => {
  await queueUploadMissCheck({ ...task, postIds: [] })
  expect(enqueue).not.toHaveBeenCalled()
  await queueUploadMissCheck(task)
  expect(enqueue).toHaveBeenCalledWith(task, UPLOAD_MISS_CHECK_DELAY_SECONDS)
  enqueue.mockRejectedValueOnce(new Error('queue down') as never)
  await expect(queueUploadMissCheck(task)).resolves.toBeUndefined()
})

describe('a ChatGPT send held for its image (#3555)', () => {
  const held = { awaitingSend: true as const, userId: 'u1', workspaceId: 'w1', postIds: ['p1'] }
  const hold = { action: 'schedule', scheduledFor: new Date('2026-11-29T09:00:00Z'), validUntil: new Date('2026-11-29T10:00:00Z') }

  it('emails the draft link saying the approved post goes out once the image is added', async () => {
    put('posts', 'p1', draft({ awaitingMedia: hold }))
    expect(await checkUploadMiss(held)).toBe('missed')
    expect(capture).toHaveBeenCalledWith(
      'u1',
      'media_upload_missed',
      expect.objectContaining({
        post_id: 'p1',
        awaiting_send: true,
        send_action: 'schedule',
        scheduled_for: '2026-11-29T09:00:00.000Z',
        approval_valid_until: '2026-11-29T10:00:00.000Z',
      }),
      undefined,
      { surface: 'mcp' }
    )
  })

  it('emails once per hold, even when the upload already had its own email', async () => {
    put('posts', 'p1', draft({ awaitingMedia: hold, mediaUploadMissedAt: new Date() }))
    expect(await checkUploadMiss(held)).toBe('missed')
    expect(await checkUploadMiss(held)).toBe('already_noticed')
    expect(capture).toHaveBeenCalledTimes(1)
  })

  it('stays quiet once the hold is gone or the image arrived', async () => {
    put('posts', 'p1', draft())
    expect(await checkUploadMiss(held)).toBe('no_posts')
    put('posts', 'p1', draft({ awaitingMedia: hold, content: { mediaUrls: ['https://x/y.png'] } }))
    expect(await checkUploadMiss(held)).toBe('has_media')
    expect(capture).not.toHaveBeenCalled()
  })
})
