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
  countOwnedTeam: async () => ({ workspaces: 1, teammates: 2 }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))

import { getPlansSummary } from '@/lib/billing/plans-summary'
import { PLANS } from '@/lib/billing/entitlements'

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
    workspacesOwned: 1,
    workspaceLimit: 1,
    teammatesUsed: 2,
    teammatesAllowed: false,
    scheduleAheadDays: 30,
  })
})

it('shows the trial end for a new sign-up', async () => {
  createdAtMs = Date.now() - 2 * 86_400_000
  userDoc = { billingModel: 'plans' }
  const summary = await getPlansSummary('u1')
  expect(summary?.tier).toBe('trial')
  expect(Date.parse(summary!.trialEndsAt!)).toBe(createdAtMs + PLANS.trialDays * 86_400_000)
  // Every sign-up's trial is Pro, and it can still be moved to another plan.
  expect(summary?.trialPlan).toBe('builder')
  expect(summary?.canTrial).toBe(true)
  // A trial schedules as far ahead as the paid plan it gives (#3591).
  expect(summary?.scheduleAheadDays).toBeNull()
})

it('carries the founding offer while it runs and the user is not paying', async () => {
  const end = Date.now() + 10 * 86_400_000
  userDoc = { billingModel: 'plans', foundingOfferEndsAt: new Date(end) }
  expect((await getPlansSummary('u1'))?.foundingOfferEndsAt).toBe(new Date(end).toISOString())

  userDoc = { billingModel: 'plans', foundingOfferEndsAt: new Date(Date.now() - 1) }
  expect((await getPlansSummary('u1'))?.foundingOfferEndsAt).toBeNull()

  userDoc = {
    billingModel: 'plans',
    foundingOfferEndsAt: new Date(end),
    proSubscriptionId: 'sub_1',
    proStatus: 'active',
    proPlan: 'builder',
  }
  expect((await getPlansSummary('u1'))?.foundingOfferEndsAt).toBeNull()
})

it('offers the founding offer to a monthly payer (a kept price included), not a yearly one', async () => {
  const end = Date.now() + 10 * 86_400_000
  const payer = {
    billingModel: 'plans',
    foundingOfferEndsAt: new Date(end),
    proSubscriptionId: 'sub_1',
    proStatus: 'active',
    proPlan: 'builder',
    proAmountCents: 1500,
  }
  userDoc = { ...payer, proInterval: 'month' }
  expect((await getPlansSummary('u1'))?.foundingOfferEndsAt).toBe(new Date(end).toISOString())
  userDoc = { ...payer, proInterval: 'year' }
  expect((await getPlansSummary('u1'))?.foundingOfferEndsAt).toBeNull()
})

it('shows a comp at a plan as that plan, comped, with no trial and no offer', async () => {
  userDoc = {
    billingModel: 'plans',
    compPlan: 'scale',
    foundingOfferEndsAt: new Date(Date.now() + 10 * 86_400_000),
  }
  expect(await getPlansSummary('u1')).toMatchObject({
    tier: 'scale',
    comped: true,
    accountLimit: 30,
    trialEndsAt: null,
    canTrial: false,
    foundingOfferEndsAt: null,
    amountCents: null,
  })
})
