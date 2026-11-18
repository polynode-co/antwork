/**
 * A post someone is looking at (the post page, `get_post`, `GET /v1/posts/{id}`)
 * is read from its network when its numbers are older than the network's floor,
 * instead of answering with what the schedule last saw. It began as one read of
 * a post nothing had read yet (2026-11-09: an AI asked how a 10-minute-old
 * LinkedIn post was doing).
 */
// Modules on the import path take a db handle at load; wantsLiveRead itself never uses it.
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({}) }),
  getAdminStorage: () => ({ bucket: () => ({}) }),
}))

import { hydratePostData, wantsLiveRead } from '@/lib/services/metrics-refresh-service'
import { LIVE_READ_MIN_AGE_MS, liveReadFloorMs } from '@/lib/metrics/refresh-cadence'
import { Timestamp } from 'firebase-admin/firestore'

const now = Date.parse('2026-11-09T18:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const publishedAgo = (ms: number, platform = 'instagram') => ({
  status: 'published',
  platform,
  publishedAt: new Date(now - ms).toISOString(),
})

describe('wantsLiveRead', () => {
  it('reads a published post nothing has read, once it is old enough', () => {
    expect(wantsLiveRead(publishedAgo(LIVE_READ_MIN_AGE_MS), now)).toBe(true)
    expect(wantsLiveRead(publishedAgo(3 * HOUR), now)).toBe(true)
  })

  it('waits out the first minutes, when a network reports almost nothing', () => {
    expect(wantsLiveRead(publishedAgo(LIVE_READ_MIN_AGE_MS - 1), now)).toBe(false)
  })

  it('reads again once the numbers are older than the floor, and not before', () => {
    const read = (ago: number) => ({ ...publishedAgo(3 * HOUR), metricsUpdatedAt: new Date(now - ago) })
    expect(liveReadFloorMs('instagram')).toBe(15 * MIN)
    expect(wantsLiveRead(read(MIN), now)).toBe(false)
    expect(wantsLiveRead(read(15 * MIN - 1), now)).toBe(false)
    expect(wantsLiveRead(read(15 * MIN), now)).toBe(true)
    expect(wantsLiveRead(read(5 * HOUR), now)).toBe(true)
  })

  it('counts an attempt as well as a read, so a failing read is not repeated on every view', () => {
    const tried = (field: string, ago: number) => ({ ...publishedAgo(3 * HOUR), [field]: new Date(now - ago) })
    expect(wantsLiveRead(tried('liveReadRequestedAt', MIN), now)).toBe(false)
    expect(wantsLiveRead(tried('liveReadRequestedAt', 20 * MIN), now)).toBe(true)
    // The field the one-time read wrote before 2026-11-18.
    expect(wantsLiveRead(tried('firstReadRequestedAt', MIN), now)).toBe(false)
    expect(wantsLiveRead(tried('firstReadRequestedAt', 20 * MIN), now)).toBe(true)
  })

  it('gives LinkedIn an hour between reads: each read costs 4 requests of its daily allowance', () => {
    const read = (ago: number) => ({ ...publishedAgo(3 * HOUR, 'linkedin'), metricsUpdatedAt: new Date(now - ago) })
    expect(liveReadFloorMs('linkedin')).toBe(HOUR)
    expect(liveReadFloorMs('LinkedIn')).toBe(HOUR)
    expect(wantsLiveRead(read(20 * MIN), now)).toBe(false)
    expect(wantsLiveRead(read(HOUR), now)).toBe(true)
  })

  it('reads an X post once and never again: X bills every read', () => {
    const x = publishedAgo(3 * HOUR, 'x')
    expect(wantsLiveRead(x, now)).toBe(true)
    expect(wantsLiveRead({ ...x, metricsUpdatedAt: new Date(now - 2 * DAY) }, now)).toBe(false)
    expect(wantsLiveRead({ ...x, firstReadRequestedAt: new Date(now - 2 * DAY) }, now)).toBe(false)
    expect(wantsLiveRead({ ...x, liveReadRequestedAt: new Date(now - 2 * DAY) }, now)).toBe(false)
  })

  it('never spends an X read for a caller that may not: the post page', () => {
    expect(wantsLiveRead(publishedAgo(3 * HOUR, 'x'), now, { billed: false })).toBe(false)
    expect(wantsLiveRead(publishedAgo(3 * HOUR, 'instagram'), now, { billed: false })).toBe(true)
  })

  it('leaves a post past the 30-day window alone once anything has read it', () => {
    const old = publishedAgo(31 * DAY)
    expect(wantsLiveRead(old, now)).toBe(true)
    expect(wantsLiveRead({ ...old, metricsUpdatedAt: new Date(now - 10 * DAY) }, now)).toBe(false)
    expect(wantsLiveRead({ ...publishedAgo(29 * DAY), metricsUpdatedAt: new Date(now - 10 * DAY) }, now)).toBe(true)
  })

  it('never reads a draft, a scheduled post, a deleted one, or one with no publish time', () => {
    expect(wantsLiveRead({ ...publishedAgo(HOUR), status: 'scheduled' }, now)).toBe(false)
    expect(wantsLiveRead({ ...publishedAgo(HOUR), deletedAt: new Date() }, now)).toBe(false)
    expect(wantsLiveRead({ status: 'published' }, now)).toBe(false)
  })

  it('takes Firestore timestamps', () => {
    const ts = (ms: number) => ({ toMillis: () => ms })
    expect(wantsLiveRead({ status: 'published', publishedAt: ts(now - HOUR) }, now)).toBe(true)
    expect(wantsLiveRead({ status: 'published', publishedAt: ts(now - HOUR), metricsUpdatedAt: ts(now - MIN) }, now)).toBe(false)
  })
})

describe('hydratePostData', () => {
  it('gives the refresh Dates, not Firestore Timestamps ("o.getTime is not a function")', () => {
    const ref = { id: 'p1' } as unknown as FirebaseFirestore.DocumentReference
    const post = hydratePostData(ref, {
      status: 'published',
      publishedAt: Timestamp.fromMillis(now - 3_600_000),
      scheduledFor: Timestamp.fromMillis(now - 3_600_000),
      createdAt: Timestamp.fromMillis(now - 7_200_000),
      updatedAt: Timestamp.fromMillis(now - 3_600_000),
    })
    expect(post.id).toBe('p1')
    expect(post.publishedAt).toBeInstanceOf(Date)
    expect(post.publishedAt?.getTime()).toBe(now - 3_600_000)
    expect(post.metricsUpdatedAt).toBeUndefined()
  })
})
