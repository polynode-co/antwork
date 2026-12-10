/**
 * A failed renewal whose grace runs out (`past-due-sweep.ts`): the accounts
 * above Free's are paused and the posts scheduled on them go to draft marked
 * `trialHeldAt`, so they do not fail as `account_paused`; the payment that
 * brings the accounts back puts the posts back on the schedule. Inside the
 * grace nothing moves, and posts on accounts that stay active are never read.
 *
 * Real: the sweep, the hold and the restore. Stubbed: Stripe, the account
 * pause (`enforcePlanAccountLimit`, its own tests in `pro-subscription.test.ts`)
 * and the plan sync, which here does what `syncProSubscription` does on a
 * recovery: unpause, then `restoreTrialHeldPosts`.
 */

class FakeTimestamp {
  constructor(private readonly ms: number) {}
  static fromMillis(ms: number) {
    return new FakeTimestamp(ms)
  }
  static now() {
    return new FakeTimestamp(Date.now())
  }
  toMillis() {
    return this.ms
  }
}

const DAY = 86_400_000
const NOW = Date.parse('2026-12-10T09:00:00Z')

type Doc = Record<string, unknown>
let users: Record<string, Doc>
let accounts: Record<string, Doc>
let posts: Record<string, Doc>
const unscheduled: string[] = []
const scheduled: Array<{ postId: string; at: number; surface: string }> = []

jest.mock('firebase-admin/firestore', () => ({
  get Timestamp() {
    return FakeTimestamp
  },
  FieldValue: { delete: () => '__delete__' },
}))

function store(name: string): Record<string, Doc> {
  return name === 'users' ? users : name === 'posts' ? posts : accounts
}

function snap(name: string, id: string) {
  const data = store(name)[id]
  return {
    id,
    exists: data !== undefined,
    get: (field: string) => data?.[field],
    data: () => data,
    ref: { update: async (fields: Doc) => update(name, id, fields) },
  }
}

function update(name: string, id: string, fields: Doc) {
  const next = { ...store(name)[id] }
  for (const [k, v] of Object.entries(fields)) {
    if (v === '__delete__') delete next[k]
    else next[k] = v
  }
  store(name)[id] = next
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const query = (filters: Array<[string, unknown]>): unknown => ({
        where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
        get: async () => ({
          docs: Object.keys(store(name))
            .filter((id) => filters.every(([f, v]) => store(name)[id][f] === v))
            .map((id) => snap(name, id)),
        }),
      })
      return {
        ...(query([]) as object),
        doc: (id: string) => ({
          get: async () => snap(name, id),
          update: async (fields: Doc) => update(name, id, fields),
        }),
      }
    },
  }),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: async () => {} }))
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (error: unknown) => {
    throw error
  },
}))
jest.mock('@/lib/posts/daily-cap', () => ({ DailyCapRefusal: class extends Error {} }))
jest.mock('@/lib/posts/posting-guards', () => ({ PostingGuardRefusal: class extends Error {} }))
jest.mock('@/lib/posts/commit-post', () => ({ PostQuotaExceededError: class extends Error {} }))
jest.mock('@/lib/posts/unschedule-post', () => ({
  unschedulePostById: async (id: string) => {
    unscheduled.push(id)
    update('posts', id, { status: 'draft' })
  },
}))
jest.mock('@/lib/posts/schedule-post', () => ({
  schedulePostById: async (input: { postId: string; at: Date; surface: string }) => {
    scheduled.push({ postId: input.postId, at: input.at.getTime(), surface: input.surface })
    update('posts', input.postId, { status: 'scheduled' })
    return { cloudTaskName: 'task' }
  },
}))

/** Free keeps one account; a recovered plan keeps them all. */
const FREE_ACCOUNTS = 1
jest.mock('@/lib/billing/pro-subscription', () => {
  const byAge = () => {
    const ids = Object.keys(accounts).sort()
    return {
      live: ids.filter((id) => accounts[id].billingState === 'billable').map((id) => snap('social_accounts', id)),
      paused: ids.filter((id) => accounts[id].billingState === 'paused').map((id) => snap('social_accounts', id)),
    }
  }
  const enforce = async (userId: string) => {
    const lapsed = users[userId].proStatus === 'past_due'
    for (const [i, id] of Object.keys(accounts).sort().entries()) {
      accounts[id].billingState = lapsed && i >= FREE_ACCOUNTS ? 'paused' : 'billable'
    }
    return { paused: 0, restored: 0 }
  }
  return {
    accountsByAge: async () => byAge(),
    enforcePlanAccountLimit: enforce,
    syncProSubscription: async (subscription: { status: string }) => {
      users.u1.proStatus = subscription.status
      await enforce('u1')
      const { restoreTrialHeldPosts } = await import('@/lib/billing/restore-held-posts')
      await restoreTrialHeldPosts('u1', NOW + 9 * DAY)
    },
  }
})

import { sweepPastDuePlans } from '@/lib/billing/past-due-sweep'

const stripe = (status: string) =>
  ({ subscriptions: { retrieve: async (id: string) => ({ id, status, latest_invoice: null }) } }) as never

const slot = (days: number) => FakeTimestamp.fromMillis(NOW + days * DAY)
const post = (accountId: string, days: number, status = 'scheduled'): Doc => ({
  ownerId: 'u1',
  workspaceId: 'ws',
  platform: 'linkedin',
  accountId,
  status,
  scheduledFor: slot(days),
})

beforeEach(() => {
  users = {
    u1: { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'business', proPastDueSince: slot(-8) },
  }
  accounts = {
    a_keep: { ownerId: 'u1', billingState: 'billable' },
    b_over: { ownerId: 'u1', billingState: 'billable' },
    c_over: { ownerId: 'u1', billingState: 'billable' },
  }
  posts = {
    p_keep: post('a_keep', 3),
    p_over: post('b_over', 3),
    p_over_later: post('c_over', 20),
    p_draft: post('b_over', 4, 'draft'),
  }
  unscheduled.length = 0
  scheduled.length = 0
})

it('holds the posts on paused accounts when the grace lapses and restores them on payment', async () => {
  const lapse = await sweepPastDuePlans(stripe('past_due'), { nowMs: NOW })
  expect(lapse).toMatchObject({ checked: 1, lapsed: 1, postsHeld: 2, failed: 0 })
  expect(accounts.b_over.billingState).toBe('paused')
  expect(accounts.c_over.billingState).toBe('paused')
  // On the paused accounts: drafts, marked, their slot kept.
  for (const id of ['p_over', 'p_over_later']) {
    expect(posts[id]).toMatchObject({ status: 'draft', trialHeldAt: FakeTimestamp.fromMillis(NOW) })
  }
  expect((posts.p_over_later.scheduledFor as FakeTimestamp).toMillis()).toBe(NOW + 20 * DAY)
  // On the account that stays active, and a draft the owner wrote: untouched.
  expect(posts.p_keep).toEqual(post('a_keep', 3))
  expect(posts.p_draft).toEqual(post('b_over', 4, 'draft'))
  expect(unscheduled.sort()).toEqual(['p_over', 'p_over_later'])

  // The next day's run moves nothing again.
  const again = await sweepPastDuePlans(stripe('past_due'), { nowMs: NOW + DAY })
  expect(again).toMatchObject({ lapsed: 1, postsHeld: 0 })

  // Paid nine days in: the accounts come back, and so do the posts still ahead.
  const recovered = await sweepPastDuePlans(stripe('active'), { nowMs: NOW + 9 * DAY })
  expect(recovered).toMatchObject({ resynced: 1, postsHeld: 0 })
  expect(accounts.b_over.billingState).toBe('billable')
  expect(scheduled).toEqual([{ postId: 'p_over_later', at: NOW + 20 * DAY, surface: 'plan_restore' }])
  expect(posts.p_over_later.status).toBe('scheduled')
  expect(posts.p_over_later).not.toHaveProperty('trialHeldAt')
  // Its slot passed while held: a draft, unmarked, as a trial-held post is.
  expect(posts.p_over).toMatchObject({ status: 'draft' })
  expect(posts.p_over).not.toHaveProperty('trialHeldAt')
})

it('moves nothing inside the grace: a failed payment keeps its queue', async () => {
  users.u1.proPastDueSince = slot(-2)
  const result = await sweepPastDuePlans(stripe('past_due'), { nowMs: NOW })
  expect(result).toMatchObject({ lapsed: 0, postsHeld: 0 })
  expect(Object.values(accounts).every((a) => a.billingState === 'billable')).toBe(true)
  expect(unscheduled).toEqual([])
  expect(posts.p_over.status).toBe('scheduled')
})

it('writes nothing on a dry run', async () => {
  const result = await sweepPastDuePlans(stripe('past_due'), { nowMs: NOW, dryRun: true })
  expect(result).toMatchObject({ lapsed: 1, postsHeld: 0 })
  expect(unscheduled).toEqual([])
  expect(posts.p_over.status).toBe('scheduled')
})

it('holds posts on accounts a plan sync paused before the sweep ran', async () => {
  // A webhook after the grace already paused them; the sweep's pause is then a no-op.
  accounts.b_over.billingState = 'paused'
  accounts.c_over.billingState = 'paused'
  const result = await sweepPastDuePlans(stripe('past_due'), { nowMs: NOW })
  expect(result.postsHeld).toBe(2)
  expect(posts.p_over.status).toBe('draft')
})
