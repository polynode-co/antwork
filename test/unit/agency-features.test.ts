/**
 * The Agency features are read off the workspace owner's plan and fail
 * CLOSED: a read failure must not hand out a paid feature (unlike
 * `ownerTeamLimits`, which fails open).
 */

let userDoc: Record<string, unknown> | undefined
let createdAtMs: number
let readFails = false
const reported: string[] = []

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: async (_e: unknown, scope: string) => {
    reported.push(scope)
  },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => {
          if (readFails) throw new Error('read failed')
          return { data: () => userDoc, createTime: { toMillis: () => createdAtMs } }
        },
      }),
    }),
  }),
}))

import { hasFeature } from '@/lib/billing/agency-features'
import { PLAN_FEATURES } from '@/lib/billing/entitlements'

const agency = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' }

beforeEach(() => {
  userDoc = undefined
  createdAtMs = Date.now() - 60 * 86_400_000
  readFails = false
  reported.length = 0
})

describe('hasFeature', () => {
  it('gives an Agency owner every feature', async () => {
    userDoc = agency
    for (const feature of PLAN_FEATURES) expect(await hasFeature('owner', feature)).toBe(true)
  })

  it('gives a comped owner every feature', async () => {
    userDoc = { billingModel: 'plans', accountAllowance: null }
    expect(await hasFeature('owner', 'approvals')).toBe(true)
  })

  it.each([
    ['Free', { billingModel: 'plans' }],
    ['the trial', { billingModel: 'plans', proTrialEndsAt: new Date(Date.now() + 86_400_000) }],
    ['Pro', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }],
    ['Business', { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' }],
    ['an ended Agency plan', { ...agency, proStatus: 'canceled' }],
  ])('gives %s none', async (_name, doc) => {
    userDoc = doc
    expect(await hasFeature('owner', 'clientLinks')).toBe(false)
  })

  it('gives legacy and per-account owners none, whatever they store', async () => {
    for (const billingModel of ['legacy', 'usage']) {
      userDoc = { ...agency, billingModel }
      expect(await hasFeature('owner', 'roles')).toBe(false)
    }
  })

  it('fails closed, and reports, when the owner cannot be read', async () => {
    readFails = true
    expect(await hasFeature('owner', 'approvals')).toBe(false)
    expect(reported).toEqual(['billing.agency_features'])
  })

  it('gives nothing without an owner', async () => {
    userDoc = agency
    expect(await hasFeature('', 'reports')).toBe(false)
  })
})
