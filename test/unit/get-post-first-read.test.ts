/**
 * `get_post` reads a post from its network once when nothing has read it yet,
 * instead of answering "never fetched" until the schedule gets to it
 * (2026-11-09: an AI asked how a 10-minute-old LinkedIn post was doing).
 */
// Modules on the import path take a db handle at load; wantsFirstRead itself never uses it.
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({}) }),
  getAdminStorage: () => ({ bucket: () => ({}) }),
}))

import { FIRST_READ_MIN_AGE_MS, hydratePostData, wantsFirstRead } from '@/lib/services/metrics-refresh-service'
import { Timestamp } from 'firebase-admin/firestore'

const now = Date.parse('2026-11-09T18:00:00Z')
const publishedAgo = (ms: number) => ({ status: 'published', publishedAt: new Date(now - ms).toISOString() })

describe('wantsFirstRead', () => {
  it('reads a published post nothing has read, once it is old enough', () => {
    expect(wantsFirstRead(publishedAgo(FIRST_READ_MIN_AGE_MS), now)).toBe(true)
    expect(wantsFirstRead(publishedAgo(3 * 3_600_000), now)).toBe(true)
  })

  it('waits out the first minutes, when a network reports almost nothing', () => {
    expect(wantsFirstRead(publishedAgo(FIRST_READ_MIN_AGE_MS - 1), now)).toBe(false)
  })

  it('leaves a post the schedule already read to the schedule', () => {
    expect(wantsFirstRead({ ...publishedAgo(3_600_000), metricsUpdatedAt: new Date(now - 60_000) }, now)).toBe(false)
  })

  it('tries once: a post get_post already tried is not read again on every call', () => {
    expect(wantsFirstRead({ ...publishedAgo(3_600_000), firstReadRequestedAt: new Date(now - 60_000) }, now)).toBe(false)
  })

  it('never reads a draft, a scheduled post, a deleted one, or one with no publish time', () => {
    expect(wantsFirstRead({ ...publishedAgo(3_600_000), status: 'scheduled' }, now)).toBe(false)
    expect(wantsFirstRead({ ...publishedAgo(3_600_000), deletedAt: new Date() }, now)).toBe(false)
    expect(wantsFirstRead({ status: 'published' }, now)).toBe(false)
  })

  it('takes a Firestore timestamp as the publish time', () => {
    const publishedAt = { toMillis: () => now - 3_600_000 }
    expect(wantsFirstRead({ status: 'published', publishedAt }, now)).toBe(true)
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
