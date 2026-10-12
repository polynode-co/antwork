/**
 * One payable account checkout per user.
 *
 * Observed once: a user fighting an Instagram bug (#1651) hit
 * the paywall three times and opened seven Checkout sessions in five minutes,
 * all payable for 24h. Paying two of them would have made two per-account
 * subscriptions, because the money guard only sees a subscription that already
 * exists and activation overwrites `accountSubscriptionId`.
 *
 * Opening a session now expires the user's older open account-billing
 * sessions, after moving every parked account onto the new one.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const calls: string[] = []
const mockCheckoutCreate = jest.fn()
const mockSessionsList = jest.fn()
const mockSessionsUpdate = jest.fn(async (id: string) => {
  calls.push(`tag:${id}`)
  return {}
})
const mockSessionsExpire = jest.fn(async (id: string) => {
  calls.push(`expire:${id}`)
  return {}
})
const mockReportServerError = jest.fn()

jest.mock('stripe', () => {
  class StripeError extends Error {}
  class StripeInvalidRequestError extends StripeError {}
  const Stripe = jest.fn().mockImplementation(() => ({
    subscriptions: { retrieve: jest.fn() },
    checkout: {
      sessions: {
        create: mockCheckoutCreate,
        list: mockSessionsList,
        update: mockSessionsUpdate,
        expire: mockSessionsExpire,
      },
    },
  }))
  ;(Stripe as unknown as { errors: unknown }).errors = { StripeError, StripeInvalidRequestError }
  return { __esModule: true, default: Stripe }
})

let pendingDocs: Array<{ data: () => Record<string, unknown>; ref: { update: jest.Mock } }>

function pendingDoc(id: string, sessionId: string) {
  return {
    data: () => ({ pendingCheckoutSessionId: sessionId }),
    ref: {
      update: jest.fn(async () => {
        calls.push(`retag:${id}`)
      }),
    },
  }
}

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: jest.fn(() => ({ seconds: 0 })) },
  FieldValue: { delete: jest.fn(() => 'DELETE') },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn((name: string) => {
      if (name === 'users') {
        return { doc: jest.fn(() => ({ get: jest.fn(async () => ({ exists: true, data: () => ({}) })) })) }
      }
      type Query = { where: () => Query; get: () => Promise<{ docs: typeof pendingDocs }> }
      const query: Query = { where: jest.fn(() => query), get: jest.fn(async () => ({ docs: pendingDocs })) }
      return query
    }),
  })),
}))
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: jest.fn(async () => 2),
  countPendingAccounts: jest.fn(async () => 1),
}))
jest.mock('@/lib/billing/account-allowance-server', () => ({ getAccountAllowance: jest.fn(async () => 2) }))
jest.mock('@/lib/usage-price-ids', () => ({
  getAccountPriceId: jest.fn(() => 'price_account'),
  isAccountPriceConfigured: jest.fn(() => true),
}))
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: (...args: unknown[]) => mockReportServerError(...args),
}))
jest.mock('@/lib/billing-analytics', () => ({ captureAccountCheckoutStarted: jest.fn() }))
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: { getOrCreateStripeCustomer: jest.fn(async () => 'cus_test') },
}))

import { ACCOUNT_BILLING_FLOW, createAccountCheckoutSession } from '@/lib/billing/account-subscription'

const INPUT = {
  userId: 'u1',
  userEmail: 'u@test.com',
  pendingAccountIds: ['acc_new'],
  workspaceId: 'ws1',
  platform: 'instagram',
  trigger: 'oauth_callback' as const,
}

beforeEach(() => {
  jest.clearAllMocks()
  calls.length = 0
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.APP_URL = 'https://app.test'
  mockCheckoutCreate.mockResolvedValue({ id: 'cs_new', url: 'https://checkout.test/new' })
  pendingDocs = [pendingDoc('acc_old', 'cs_old'), pendingDoc('acc_new', 'cs_new')]
  mockSessionsList.mockResolvedValue({
    data: [
      { id: 'cs_old', metadata: { flow: ACCOUNT_BILLING_FLOW, firebase_uid: 'u1' } },
      { id: 'cs_new', metadata: { flow: ACCOUNT_BILLING_FLOW, firebase_uid: 'u1' } },
      { id: 'cs_plan', metadata: { flow: 'plan_upgrade' } },
    ],
  })
})

describe('createAccountCheckoutSession supersedes older open checkouts', () => {
  it('expires every other open account-billing session, and only those', async () => {
    await createAccountCheckoutSession(INPUT)
    expect(mockSessionsList).toHaveBeenCalledWith({ customer: 'cus_test', status: 'open', limit: 100 })
    expect(mockSessionsExpire.mock.calls.map((c) => c[0])).toEqual(['cs_old'])
  })

  it('tags the old session as superseded so the webhook does not count an abandonment', async () => {
    await createAccountCheckoutSession(INPUT)
    expect(mockSessionsUpdate).toHaveBeenCalledWith('cs_old', {
      metadata: { flow: ACCOUNT_BILLING_FLOW, firebase_uid: 'u1', superseded_by: 'cs_new' },
    })
  })

  it('moves parked accounts onto the new session BEFORE expiring the old one', async () => {
    // Otherwise the expired webhook releases accounts the new checkout charges for.
    await createAccountCheckoutSession(INPUT)
    expect(calls).toEqual(['retag:acc_old', 'tag:cs_old', 'expire:cs_old'])
    expect(pendingDocs[0].ref.update).toHaveBeenCalledWith({ pendingCheckoutSessionId: 'cs_new' })
    expect(pendingDocs[1].ref.update).not.toHaveBeenCalled()
  })

  it('still returns the new checkout when Stripe refuses the clean-up, and reports it', async () => {
    mockSessionsList.mockRejectedValue(new Error('stripe down'))
    await expect(createAccountCheckoutSession(INPUT)).resolves.toEqual({
      url: 'https://checkout.test/new',
      sessionId: 'cs_new',
    })
    expect(mockReportServerError).toHaveBeenCalledWith(
      expect.any(Error),
      'billing.supersede_checkout',
      expect.objectContaining({ $exception_fingerprint: 'billing:supersede_checkout' })
    )
  })
})

describe('webhook side', () => {
  const WEBHOOK = readFileSync(join(process.cwd(), 'src/lib/webhook-processing.ts'), 'utf8')

  it('does not count a superseded session as abandoned', () => {
    const fn = WEBHOOK.slice(
      WEBHOOK.indexOf('async function handleCheckoutExpired'),
      WEBHOOK.indexOf('captureAccountCheckoutAbandoned({', WEBHOOK.indexOf('async function handleCheckoutExpired'))
    )
    expect(fn).toContain('checkoutSession.metadata?.superseded_by')
  })

  it('reports a second live per-account subscription before overwriting the stored id', () => {
    const fn = WEBHOOK.slice(
      WEBHOOK.indexOf('async function activatePendingAccounts'),
      WEBHOOK.indexOf('async function handleCheckoutExpired')
    )
    const check = fn.indexOf("'billing.duplicate_account_subscription'")
    expect(check).toBeGreaterThan(-1)
    expect(check).toBeLessThan(fn.indexOf('accountSubscriptionId: subscriptionId'))
  })
})
