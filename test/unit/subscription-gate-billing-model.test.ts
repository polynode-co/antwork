/**
 * The subscription gate on the web routes (`verifySubscriptionAccess`).
 *
 * It predates per-account pricing and the plans: it admits only `active` or
 * `trialing`. On `plans` (every prd user since 2026-10-30) and `usage`, a
 * canceled or absent subscription is the free tier, not a lockout. On
 * 2026-10-31 it refused a plans user's media upload with "Subscription
 * required" because their old subscription was canceled.
 */

const docs: Record<string, { data: Record<string, unknown>; createMs: number }> = {}

jest.mock('@/lib/firebase-admin', () => ({
  assertVerifiedEmail: jest.fn(),
  getAdminAuth: jest.fn(),
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () =>
          docs[id]
            ? { exists: true, data: () => docs[id].data, createTime: { toMillis: () => docs[id].createMs } }
            : { exists: false, data: () => undefined, createTime: null },
      }),
    }),
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))

import { verifySubscriptionAccess } from '@/lib/api-auth'

const OLD = Date.parse('2026-01-01T00:00:00Z')

beforeEach(() => {
  for (const k of Object.keys(docs)) delete docs[k]
  delete process.env.PLANS_LAUNCHED_AT
})

it('lets a plans user through with a canceled subscription', async () => {
  docs.u = { data: { billingModel: 'plans', subscriptionStatus: 'canceled' }, createMs: OLD }
  expect((await verifySubscriptionAccess('u')).hasAccess).toBe(true)
})

it('lets a usage user through with no subscription', async () => {
  docs.u = { data: { billingModel: 'usage' }, createMs: OLD }
  expect((await verifySubscriptionAccess('u')).hasAccess).toBe(true)
})

it('treats a document born after the plans launch as plans, whatever it stores', async () => {
  process.env.PLANS_LAUNCHED_AT = '2026-10-30T08:30:00Z'
  docs.u = { data: { subscriptionStatus: 'canceled' }, createMs: Date.parse('2026-10-31T00:00:00Z') }
  expect((await verifySubscriptionAccess('u')).hasAccess).toBe(true)
})

it('still refuses a legacy user whose subscription is canceled', async () => {
  docs.u = { data: { billingModel: 'legacy', subscriptionStatus: 'canceled' }, createMs: OLD }
  expect((await verifySubscriptionAccess('u')).hasAccess).toBe(false)
})

it('still admits a legacy user with an active subscription', async () => {
  docs.u = { data: { billingModel: 'legacy', subscriptionStatus: 'active' }, createMs: OLD }
  expect((await verifySubscriptionAccess('u')).hasAccess).toBe(true)
})
