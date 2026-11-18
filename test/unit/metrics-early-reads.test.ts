/**
 * A just-published post is read 15 minutes, 1 hour and 3 hours after it goes
 * out, queued at publish, so its first numbers do not wait for the 6-hourly
 * refresh. X is never read early: it bills per read.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({}) }),
  getAdminStorage: () => ({ bucket: () => ({}) }),
}))
const enqueue = jest.fn()
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { enqueueMetricsEarlyRead: (...args: unknown[]) => enqueue(...args) },
}))

import { earlyReadVerdict } from '@/lib/services/metrics-refresh-service'
import { EARLY_READ_SKIP_IF_READ_WITHIN_MS, earlyReadDelaysSeconds } from '@/lib/metrics/refresh-cadence'
import { queueEarlyReads } from '@/lib/metrics/early-reads'

const now = Date.parse('2026-11-18T18:00:00Z')

describe('earlyReadDelaysSeconds', () => {
  it('reads at 15 minutes, 1 hour and 3 hours', () => {
    expect(earlyReadDelaysSeconds('instagram')).toEqual([900, 3600, 10800])
    expect(earlyReadDelaysSeconds('linkedin')).toEqual([900, 3600, 10800])
    expect(earlyReadDelaysSeconds(undefined)).toEqual([900, 3600, 10800])
  })

  it('never reads X early', () => {
    expect(earlyReadDelaysSeconds('x')).toEqual([])
    expect(earlyReadDelaysSeconds('X')).toEqual([])
  })
})

describe('queueEarlyReads', () => {
  beforeEach(() => enqueue.mockReset())

  it('queues one task per delay', async () => {
    enqueue.mockResolvedValue('task')
    await queueEarlyReads('post1', 'tiktok')
    expect(enqueue.mock.calls).toEqual([
      [{ postId: 'post1' }, 900],
      [{ postId: 'post1' }, 3600],
      [{ postId: 'post1' }, 10800],
    ])
  })

  it('queues nothing for X', async () => {
    await queueEarlyReads('post1', 'x')
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('never fails the publish when the queue refuses', async () => {
    enqueue.mockRejectedValue(new Error('queue down'))
    await expect(queueEarlyReads('post1', 'youtube')).resolves.toBeUndefined()
    expect(enqueue).toHaveBeenCalledTimes(1)
  })
})

describe('earlyReadVerdict', () => {
  const published = { status: 'published', platform: 'instagram', publishedAt: new Date(now - 900_000) }

  it('reads a published post', () => {
    expect(earlyReadVerdict(published, now)).toBe('read')
  })

  it('skips a post something read in the last few minutes', () => {
    const recent = new Date(now - EARLY_READ_SKIP_IF_READ_WITHIN_MS + 1)
    expect(earlyReadVerdict({ ...published, metricsUpdatedAt: recent }, now)).toBe('read_recently')
    expect(earlyReadVerdict({ ...published, metricsUpdatedAt: new Date(now - EARLY_READ_SKIP_IF_READ_WITHIN_MS) }, now)).toBe('read')
  })

  it('skips a post that is gone, deleted, no longer published, or on X', () => {
    expect(earlyReadVerdict(undefined, now)).toBe('missing')
    expect(earlyReadVerdict({ ...published, deletedAt: new Date() }, now)).toBe('not_published')
    expect(earlyReadVerdict({ ...published, status: 'failed' }, now)).toBe('not_published')
    expect(earlyReadVerdict({ ...published, platform: 'x' }, now)).toBe('checkpoints')
  })
})
