/**
 * Analytics on the plans: Free goes without, every paid tier, the trial, the
 * comp and every older billing model keep them. Fails open.
 */

let userDoc: Record<string, unknown> | undefined
let createdAtMs: number
let readFails = false

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => {
          if (readFails) throw new Error('unavailable')
          return { data: () => userDoc, createTime: { toMillis: () => createdAtMs } }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))

import { ownerHasAnalytics, ownerHasDiscovery } from '@/lib/billing/analytics-access'

const DAY = 86_400_000

beforeEach(() => {
  userDoc = {}
  createdAtMs = Date.now() - 60 * DAY
  readFails = false
})

it('closes analytics for Free on the plans', async () => {
  userDoc = { billingModel: 'plans' }
  expect(await ownerHasAnalytics('u1')).toBe(false)
})

it('keeps them for the trial, both paid plans and the comp', async () => {
  for (const doc of [
    { billingModel: 'plans', proTrialEndsAt: new Date(Date.now() + DAY) },
    { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
    { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' },
    { billingModel: 'plans', accountAllowance: null },
  ]) {
    userDoc = doc
    expect(await ownerHasAnalytics('u1')).toBe(true)
  }
})

it('changes nothing for per-account and legacy users', async () => {
  userDoc = { billingModel: 'usage' }
  expect(await ownerHasAnalytics('u1')).toBe(true)
  userDoc = { billingModel: 'legacy' }
  expect(await ownerHasAnalytics('u1')).toBe(true)
})

it('fails open on a read failure or an unknown owner', async () => {
  readFails = true
  expect(await ownerHasAnalytics('u1')).toBe(true)
  expect(await ownerHasAnalytics(undefined)).toBe(true)
})

it('closes viral discovery for Free and keeps it for the trial and paid plans', async () => {
  userDoc = { billingModel: 'plans' }
  expect(await ownerHasDiscovery('u1')).toBe(false)
  for (const doc of [
    { billingModel: 'plans', proTrialEndsAt: new Date(Date.now() + DAY) },
    { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
    { billingModel: 'plans', accountAllowance: null },
    { billingModel: 'usage' },
  ]) {
    userDoc = doc
    expect(await ownerHasDiscovery('u1')).toBe(true)
  }
  readFails = true
  expect(await ownerHasDiscovery('u1')).toBe(true)
})
