/**
 * Free/Pro plans meter posts: 10 a calendar month on Free, none on Pro or in
 * the trial. Every other billing model stays uncapped, which is what keeps
 * this inert for current users.
 */

let userDoc: Record<string, unknown> | undefined;
let userCreatedAtMs: number | null;
let committedPosts: number;

function postsQuery() {
  const query = {
    where: () => query,
    limit: () => query,
    get: async () => ({
      docs: Array.from({ length: committedPosts }, () => ({ get: () => undefined })),
    }),
  };
  return query;
}

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn() } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          doc: () => ({
            get: async () => ({
              data: () => userDoc,
              createTime:
                userCreatedAtMs === null ? undefined : { toMillis: () => userCreatedAtMs },
            }),
          }),
        };
      }
      return postsQuery();
    },
  })),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => {}) }))

import { getPostQuotaSnapshot } from '@/lib/quota-helpers'

const NOW = new Date('2026-11-10T12:00:00Z')

beforeEach(() => {
  userDoc = { plan: 'free', subscriptionStatus: 'active' }
  userCreatedAtMs = Date.parse('2026-10-01T00:00:00Z')
  committedPosts = 4
  delete process.env.PLANS_LAUNCHED_AT
})

afterAll(() => {
  delete process.env.PLANS_LAUNCHED_AT
})

describe('getPostQuotaSnapshot under Free/Pro plans', () => {
  it('leaves a per-account user uncapped', async () => {
    const snapshot = await getPostQuotaSnapshot('u1', { now: NOW })
    expect(snapshot.limit).toBeNull()
  })

  it('caps a Free user at 10 a month and counts what they used', async () => {
    userDoc = { billingModel: 'plans' }
    const snapshot = await getPostQuotaSnapshot('u1', { now: NOW })
    expect(snapshot).toMatchObject({ plan: 'free', limit: 10, used: 4, remaining: 6 })
    expect(snapshot.cycle.start.toISOString()).toBe('2026-11-01T00:00:00.000Z')
  })

  it('does not cap the trial or Pro', async () => {
    userDoc = { billingModel: 'plans', proTrialEndsAt: new Date('2026-11-20T00:00:00Z') }
    expect((await getPostQuotaSnapshot('u1', { now: NOW })).limit).toBeNull()

    userDoc = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active' }
    const pro = await getPostQuotaSnapshot('u1', { now: NOW })
    expect(pro).toMatchObject({ plan: 'pro', limit: null })
  })

  it('caps a user born after the launch even when a stale tab stamped usage', async () => {
    process.env.PLANS_LAUNCHED_AT = '2026-10-26T00:00:00Z'
    userDoc = { billingModel: 'usage' }
    userCreatedAtMs = Date.parse('2026-10-27T00:00:00Z')
    expect((await getPostQuotaSnapshot('u1', { now: NOW })).limit).toBe(10)

    // Born before it: untouched.
    userCreatedAtMs = Date.parse('2026-10-25T00:00:00Z')
    expect((await getPostQuotaSnapshot('u1', { now: NOW })).limit).toBeNull()
  })
})
