/**
 * The drop to Free cuts the queue to what Free allows: per month, the
 * earliest posts keep Free's slots (counting what that month already
 * published), posts on paused accounts go to draft without taking a slot,
 * and a migrated user's grace keeps everything before it.
 */

class FakeTimestamp {
  constructor(private readonly ms: number) {}
  static fromMillis(ms: number) {
    return new FakeTimestamp(ms)
  }
  toMillis() {
    return this.ms
  }
  toDate() {
    return new Date(this.ms)
  }
}

type Post = { id: string; accountId: string; at: string; cloudTaskName?: string }
let posts: Post[] = []
let publishedBefore = 0
const unscheduled: string[] = []
const updates: Array<{ id: string; fields: Record<string, unknown> }> = []

jest.mock('firebase-admin/firestore', () => ({
  get Timestamp() {
    return FakeTimestamp
  },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = {
        where: () => query,
        orderBy: () => query,
        get: async () => ({
          docs: [...posts]
            .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
            .map((p) => ({
              id: p.id,
              data: () => ({ accountId: p.accountId, cloudTaskName: p.cloudTaskName }),
              get: (field: string) =>
                field === 'accountId'
                  ? p.accountId
                  : field === 'scheduledFor'
                    ? FakeTimestamp.fromMillis(Date.parse(p.at))
                    : undefined,
            })),
        }),
        doc: (id: string) => ({
          update: async (fields: Record<string, unknown>) => {
            updates.push({ id, fields })
          },
        }),
      }
      return query
    },
  }),
}))
jest.mock('@/lib/quota-helpers', () => ({ countCommittedPosts: async () => publishedBefore }))
jest.mock('@/lib/posts/unschedule-post', () => ({
  unschedulePostById: async (id: string) => {
    unscheduled.push(id)
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/billing/pro-subscription', () => ({ accountIdsPausedOnFree: async () => ['paused-acc'] }))

import { holdPostsOverFree, planFreePostHold } from '@/lib/billing/trial-end-posts'

const FROM = Date.parse('2026-11-06T09:00:00Z')

/** `n` posts on `account`, one a day from `start`. */
function daily(prefix: string, n: number, start: string, account = 'acc'): Post[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    accountId: account,
    at: new Date(Date.parse(start) + i * 86_400_000).toISOString(),
  }))
}

beforeEach(() => {
  posts = []
  publishedBefore = 0
  unscheduled.length = 0
  updates.length = 0
})

it('keeps the earliest 10 of each month and holds the rest', async () => {
  posts = [...daily('nov', 15, '2026-11-10T10:00:00Z'), ...daily('dec', 12, '2026-12-01T10:00:00Z')]
  const plan = await planFreePostHold({ userId: 'u', user: {}, fromMs: FROM, pausingAccountIds: new Set() })
  expect(plan).toMatchObject({ overCap: 7, onPausedAccounts: 0, kept: 20 })
  expect(plan.hold.map((d) => d.id)).toEqual([
    'nov11', 'nov12', 'nov13', 'nov14', 'nov15', 'dec11', 'dec12',
  ])
})

it("counts what the drop's own month already published", async () => {
  publishedBefore = 8
  posts = daily('nov', 5, '2026-11-10T10:00:00Z')
  const plan = await planFreePostHold({ userId: 'u', user: {}, fromMs: FROM, pausingAccountIds: new Set() })
  expect(plan).toMatchObject({ overCap: 3, kept: 2 })
})

it('holds every post on a paused account without spending a slot', async () => {
  posts = [...daily('live', 10, '2026-11-10T10:00:00Z'), ...daily('p', 3, '2026-11-08T10:00:00Z', 'paused-acc')]
  const plan = await planFreePostHold({
    userId: 'u',
    user: {},
    fromMs: FROM,
    pausingAccountIds: new Set(['paused-acc']),
  })
  expect(plan).toMatchObject({ overCap: 0, onPausedAccounts: 3, kept: 10 })
})

it("keeps everything before a migrated user's grace ends", async () => {
  posts = daily('nov', 15, '2026-11-10T10:00:00Z')
  const user = { freeGraceEndsAt: FakeTimestamp.fromMillis(Date.parse('2026-11-20T00:00:00Z')) }
  const plan = await planFreePostHold({ userId: 'u', user, fromMs: FROM, pausingAccountIds: new Set() })
  // Nov 10-19 are inside the grace; Nov 20-24 are the month's first five counted.
  expect(plan).toMatchObject({ overCap: 0, kept: 15 })
})

it('moves held posts to draft and marks them, at the drop', async () => {
  posts = [...daily('nov', 12, '2026-11-10T10:00:00Z'), ...daily('p', 1, '2026-11-09T10:00:00Z', 'paused-acc')]
  const result = await holdPostsOverFree({ userId: 'u', user: {}, fromMs: FROM })
  expect(result).toEqual({ moved: 3, overCap: 2, onPausedAccounts: 1, kept: 10 })
  expect(unscheduled.sort()).toEqual(['nov11', 'nov12', 'p1'])
  expect(updates.every((u) => (u.fields.trialHeldAt as FakeTimestamp).toMillis() === FROM)).toBe(true)
})

it('reads nothing more when nothing is queued', async () => {
  const plan = await planFreePostHold({ userId: 'u', user: {}, fromMs: FROM, pausingAccountIds: new Set() })
  expect(plan).toEqual({ hold: [], overCap: 0, onPausedAccounts: 0, kept: 0 })
})

describe("a migrated user's grace end (sweepFreeGrace)", () => {
  const END = Date.parse('2026-11-30T23:59:59Z')
  const user = { freeGraceEndsAt: FakeTimestamp.fromMillis(END) }

  it('holds the queue past Free once the grace is over, stamped for the restore on upgrade', async () => {
    posts = daily('dec', 14, '2026-12-02T10:00:00Z')
    // Run within the hour after the end, as the hourly sweep does.
    const result = await holdPostsOverFree({ userId: 'u', user, fromMs: END + 30 * 60_000 })
    expect(result).toEqual({ moved: 4, overCap: 4, onPausedAccounts: 0, kept: 10 })
    expect(unscheduled.sort()).toEqual(['dec11', 'dec12', 'dec13', 'dec14'])
    // `trialHeldAt` is what `restoreTrialHeldPosts` reads on upgrade.
    expect(updates.map((u) => Object.keys(u.fields))).toEqual(Array(4).fill(['trialHeldAt']))
  })

  it('plans at the notice the same posts the end moves', async () => {
    posts = daily('dec', 14, '2026-12-02T10:00:00Z')
    const planned = await planFreePostHold({ userId: 'u', user, fromMs: END, pausingAccountIds: new Set() })
    expect(planned.hold.map((d) => d.id)).toEqual(['dec11', 'dec12', 'dec13', 'dec14'])
  })
})

describe('a cancelled paid plan ending (syncProSubscription, #3399)', () => {
  // The user document as the sync read it, before the end: still the payer's.
  const payer = { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business', proCancelAtPeriodEnd: true }
  const END = Date.parse('2026-11-25T14:05:00Z')

  it('moves the posts past Free to draft and keeps the ones within it, as a trial end does', async () => {
    publishedBefore = 6
    posts = [
      ...daily('nov', 5, '2026-11-26T10:00:00Z'),
      ...daily('dec', 12, '2026-12-01T10:00:00Z'),
      ...daily('p', 2, '2026-11-27T10:00:00Z', 'paused-acc'),
    ]
    const result = await holdPostsOverFree({ userId: 'u', user: payer, fromMs: END })
    // November had 6 already: 4 of the 5 left keep a slot. December keeps its first 10.
    expect(result).toEqual({ moved: 5, overCap: 3, onPausedAccounts: 2, kept: 14 })
    expect(unscheduled.sort()).toEqual(['dec11', 'dec12', 'nov5', 'p1', 'p2'])
    // The same mark as a trial's end, so a later plan puts them back.
    expect(updates.map((u) => Object.keys(u.fields))).toEqual(Array(5).fill(['trialHeldAt']))
  })

  it('moves nothing when the queue fits Free', async () => {
    posts = daily('dec', 10, '2026-12-01T10:00:00Z')
    const result = await holdPostsOverFree({ userId: 'u', user: payer, fromMs: END })
    expect(result).toEqual({ moved: 0, overCap: 0, onPausedAccounts: 0, kept: 10 })
    expect(unscheduled).toEqual([])
  })
})
