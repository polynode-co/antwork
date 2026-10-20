/** The summary the app shell meters Free/Pro plans users with. */

let userDoc: Record<string, unknown> | undefined
let createdAtMs: number

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ data: () => userDoc, createTime: { toMillis: () => createdAtMs } }),
      }),
    }),
  }),
}))
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => 4,
  countPausedAccounts: async () => 1,
  getPostQuotaSnapshot: async () => ({ used: 7 }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))

import { getPlansSummary } from '@/lib/billing/plans-summary'

beforeEach(() => {
  delete process.env.PLANS_LAUNCHED_AT
  createdAtMs = Date.now() - 30 * 86_400_000
})

it('is null for anyone not on the plans model', async () => {
  userDoc = { billingModel: 'usage' }
  expect(await getPlansSummary('u1')).toBeNull()
})

it('meters a Free user', async () => {
  userDoc = { billingModel: 'plans' }
  expect(await getPlansSummary('u1')).toMatchObject({
    tier: 'free',
    accountLimit: 2,
    analytics: false,
    accountsUsed: 4,
    accountsPaused: 1,
    postsPerMonth: 10,
    postsUsed: 7,
    trialEndsAt: null,
  })
})

it('shows the trial end for a new sign-up', async () => {
  createdAtMs = Date.now() - 2 * 86_400_000
  userDoc = { billingModel: 'plans' }
  const summary = await getPlansSummary('u1')
  expect(summary?.tier).toBe('trial')
  expect(Date.parse(summary!.trialEndsAt!)).toBe(createdAtMs + 14 * 86_400_000)
})
