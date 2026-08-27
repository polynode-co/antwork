/**
 * One customer, one per-account subscription. Forever.
 *
 * THE DEFECT THIS LOCKS DOWN, observed in dev on 2026-08-27: a user connected a
 * 3rd account, paid $5 at quantity 1, then connected a 4th and was sent to
 * Checkout again — creating a SECOND subscription at quantity 2 beside the
 * first. Two subscriptions on `cus_EXAMPLE3`, 60 seconds apart, billing
 * $15/mo for four accounts instead of $10.
 *
 * The cause was that `checkSocialAccountLimit` throws whenever the allowance is
 * crossed and every caller answered that by opening a checkout. Nothing ever
 * asked whether a card was already on file, so the "later connects are silent"
 * half of the pricing model did not exist.
 *
 * These are behavioural rather than source-reading tests on purpose: the
 * existing static suites all passed while this was broken, because the wiring
 * they assert on was correct and the DECISION was missing.
 */

const mockSubscriptionsRetrieve = jest.fn()
const mockCheckoutCreate = jest.fn()
const mockSubscriptionItemsUpdate = jest.fn()

jest.mock('stripe', () => {
  // Declared INSIDE the factory: jest hoists this call above the file's
  // top-level bindings, so anything referenced here must be created here.
  class StripeError extends Error {
    code?: string
    type?: string
    constructor(message: string, code?: string) {
      super(message)
      this.code = code
    }
  }
  class StripeInvalidRequestError extends StripeError {}
  const Stripe = jest.fn().mockImplementation(() => ({
    subscriptions: { retrieve: mockSubscriptionsRetrieve },
    subscriptionItems: { update: mockSubscriptionItemsUpdate },
    checkout: { sessions: { create: mockCheckoutCreate } },
  }))
  // `stripe-retry.ts` classifies with `instanceof Stripe.errors.StripeError`,
  // so the base class has to exist on the mock too or every call throws
  // "Right-hand side of 'instanceof' is not an object".
  ;(Stripe as unknown as { errors: unknown }).errors = { StripeError, StripeInvalidRequestError }
  return { __esModule: true, default: Stripe }
})

let userDocData: Record<string, unknown> | undefined

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn(() => ({
      doc: jest.fn(() => ({
        get: jest.fn(async () => ({ exists: true, data: () => userDocData })),
      })),
    })),
  })),
  admin: {
    firestore: {
      Timestamp: { now: jest.fn(() => ({ seconds: 0 })) },
      FieldValue: { delete: jest.fn(() => 'DELETE') },
    },
  },
}))

jest.mock('@/lib/quota-helpers', () => ({ countBillableAccounts: jest.fn(async () => 4) }))
jest.mock('@/lib/usage-price-ids', () => ({
  getAccountPriceId: jest.fn(() => 'price_account'),
  isAccountPriceConfigured: jest.fn(() => true),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: { getOrCreateStripeCustomer: jest.fn(async () => 'cus_test') },
}))

import Stripe from 'stripe'
import {
  createAccountCheckoutSession,
  DuplicateAccountSubscriptionError,
  firstOfNextMonthUtc,
  getLiveAccountSubscription,
} from '@/lib/billing/account-subscription'

const FakeStripeInvalidRequestError = (
  Stripe as unknown as { errors: { StripeInvalidRequestError: new (m: string, c?: string) => Error } }
).errors.StripeInvalidRequestError

const LIVE = { id: 'sub_1', status: 'active', items: { data: [{ id: 'si_1', price: { id: 'price_account' }, quantity: 1 }] } }

beforeEach(() => {
  jest.clearAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.APP_URL = 'https://app.test'
  userDocData = { email: 'u@test.com', accountSubscriptionId: 'sub_1' }
  mockCheckoutCreate.mockResolvedValue({ id: 'cs_1', url: 'https://checkout.test/1' })
})

describe('getLiveAccountSubscription', () => {
  it('is null when the user has never checked out', async () => {
    userDocData = { email: 'u@test.com' }
    await expect(getLiveAccountSubscription('u1')).resolves.toBeNull()
    expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled()
  })

  it.each(['active', 'trialing', 'past_due'])('reuses a %s subscription', async (status) => {
    mockSubscriptionsRetrieve.mockResolvedValue({ ...LIVE, status })
    await expect(getLiveAccountSubscription('u1')).resolves.toMatchObject({ id: 'sub_1' })
  })

  it('reuses past_due rather than selling a second subscription', async () => {
    // Dunning is not a provisioning problem. The card is still attached and the
    // mandate still live, so the answer to a failed payment is never "here is
    // another subscription to fail alongside it".
    mockSubscriptionsRetrieve.mockResolvedValue({ ...LIVE, status: 'past_due' })
    expect(await getLiveAccountSubscription('u1')).not.toBeNull()
  })

  it.each(['canceled', 'incomplete_expired'])('starts fresh after %s', async (status) => {
    mockSubscriptionsRetrieve.mockResolvedValue({ ...LIVE, status })
    await expect(getLiveAccountSubscription('u1')).resolves.toBeNull()
  })

  it('treats a vanished id as no subscription', async () => {
    mockSubscriptionsRetrieve.mockRejectedValue(
      new FakeStripeInvalidRequestError('No such subscription', 'resource_missing')
    )
    await expect(getLiveAccountSubscription('u1')).resolves.toBeNull()
  })

  it('THROWS on any other Stripe failure instead of reporting "no subscription"', async () => {
    // The asymmetry that matters. Swallowing a timeout here would route the
    // caller into Checkout and mint the duplicate this whole module exists to
    // prevent. A refused connection is recoverable; a second subscription bills
    // silently every month until a human notices.
    mockSubscriptionsRetrieve.mockRejectedValue(new Error('connection reset'))
    await expect(getLiveAccountSubscription('u1')).rejects.toThrow('connection reset')
  })
})

describe('createAccountCheckoutSession', () => {
  const input = {
    userId: 'u1',
    userEmail: 'u@test.com',
    pendingAccountIds: ['a1'],
    workspaceId: 'w1',
  }

  it('refuses to open a second subscription for the same user', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue(LIVE)
    await expect(createAccountCheckoutSession(input)).rejects.toBeInstanceOf(
      DuplicateAccountSubscriptionError
    )
    expect(mockCheckoutCreate).not.toHaveBeenCalled()
  })

  it('charges nothing at card capture', async () => {
    userDocData = { email: 'u@test.com' }
    await createAccountCheckoutSession(input)
    const params = mockCheckoutCreate.mock.calls[0][0]
    // A future anchor with no proration makes the amount due today zero while
    // still collecting the card and setting up the off-session mandate.
    expect(params.subscription_data.proration_behavior).toBe('none')
    expect(params.subscription_data.billing_cycle_anchor).toBe(firstOfNextMonthUtc())
    expect(params.subscription_data.billing_cycle_anchor * 1000).toBeGreaterThan(Date.now())
    expect(params.payment_method_collection).toBe('always')
  })

  it('keeps firebase_uid on both the session and the subscription', async () => {
    userDocData = { email: 'u@test.com' }
    await createAccountCheckoutSession(input)
    const params = mockCheckoutCreate.mock.calls[0][0]
    expect(params.metadata.firebase_uid).toBe('u1')
    expect(params.subscription_data.metadata.firebase_uid).toBe('u1')
  })
})

describe('firstOfNextMonthUtc', () => {
  it('rolls the year over in December', () => {
    const dec = new Date(Date.UTC(2026, 11, 15))
    expect(new Date(firstOfNextMonthUtc(dec) * 1000).toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })

  it('is always in the future and under a month out, which Stripe requires', () => {
    for (const day of [1, 15, 28, 31]) {
      for (const month of [0, 1, 6, 11]) {
        const now = new Date(Date.UTC(2026, month, Math.min(day, 28), 23, 59))
        const anchor = firstOfNextMonthUtc(now) * 1000
        expect(anchor).toBeGreaterThan(now.getTime())
        expect(anchor - now.getTime()).toBeLessThan(32 * 24 * 3600 * 1000)
      }
    }
  })
})

/**
 * The legacy plan handlers must not touch a per-account subscription.
 *
 * Source-level because the failure mode is a handler that forgot the guard, and
 * the guard has to be the FIRST thing each one does — everything after it
 * assumes a plan subscription. Read against the real dev incident: two
 * per-account subscriptions 44 seconds apart tripped the 10-second
 * "genuine duplicate" threshold in `handleSubscriptionCreated` and both were
 * cancelled one second after the second was paid for.
 */
describe('legacy plan handlers ignore per-account subscriptions', () => {
  const SOURCE = require('fs').readFileSync(
    require('path').join(process.cwd(), 'src/lib/webhook-processing.ts'),
    'utf8'
  ) as string

  const handlerBody = (name: string) => {
    const start = SOURCE.indexOf(`async function ${name}(`)
    expect(start).toBeGreaterThan(-1)
    return SOURCE.slice(start, start + 900)
  }

  it.each([
    'handleSubscriptionCreated',
    'handleSubscriptionUpdated',
    'handleSubscriptionDeleted',
  ])('%s guards before doing anything else', (name) => {
    const body = handlerBody(name)
    expect(body).toContain('isAccountBillingSubscription(subscription)')
    // Before the customer lookup, which is where the plan logic begins.
    const guardAt = body.indexOf('isAccountBillingSubscription')
    const lookupAt = body.indexOf('customers.retrieve')
    if (lookupAt > -1) expect(guardAt).toBeLessThan(lookupAt)
  })

  it('keys the guard on subscription metadata, not the checkout session', () => {
    // The session is long gone by the time a quantity change or a cancellation
    // arrives. Only `subscription_data.metadata` survives on the object itself.
    const fn = SOURCE.slice(SOURCE.indexOf('function isAccountBillingSubscription'))
    expect(fn.slice(0, 200)).toContain('subscription.metadata?.flow === ACCOUNT_BILLING_FLOW')
  })

  it('never downgrades a plan when a per-account subscription ends', () => {
    // A grandfathered user holds BOTH. Cancelling the per-account one must not
    // touch the plan the other one pays for.
    const fn = SOURCE.slice(
      SOURCE.indexOf('async function clearAccountSubscription'),
      SOURCE.indexOf('async function clearAccountSubscription') + 1200
    )
    expect(fn).toContain('accountSubscriptionId')
    expect(fn).not.toMatch(/plan:\s*'free'/)
    // A stale delete for an already-replaced subscription must not clear the
    // live one.
    expect(fn).toContain('stored !== subscription.id')
  })

  it('sets the flow marker on the subscription at checkout', () => {
    const subs = require('fs').readFileSync(
      require('path').join(process.cwd(), 'src/lib/billing/account-subscription.ts'),
      'utf8'
    ) as string
    const block = subs.slice(subs.indexOf('subscription_data: {'))
    expect(block.slice(0, 600)).toContain('flow: ACCOUNT_BILLING_FLOW')
  })
})

/**
 * Proration, and the window in which it must not apply.
 *
 * Checkout sets `billing_cycle_anchor` to the 1st of next month with
 * `proration_behavior: 'none'`, so the remainder of the current month is free.
 * Prorating a quantity change made INSIDE that window bills for a period the
 * user's other accounts got for nothing: connect a 3rd account on the 27th and
 * pay zero until the 1st, connect a 4th on the 29th and pay ~$0.32 for the same
 * three days. One window, one rule.
 */
describe('syncAccountQuantity proration', () => {
  const HOUR = 3600 * 1000

  const subscriptionWith = (anchorMs: number) => ({
    id: 'sub_1',
    status: 'active',
    billing_cycle_anchor: Math.floor(anchorMs / 1000),
    items: { data: [{ id: 'si_1', price: { id: 'price_account' }, quantity: 1 }] },
  })

  const prorationUsed = () => mockSubscriptionItemsUpdate.mock.calls[0][1].proration_behavior

  it('does not prorate before the first invoice', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue(subscriptionWith(Date.now() + 72 * HOUR))
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    const result = await syncAccountQuantity('u1')

    expect(result).toEqual({ changed: true, from: 1, to: 2 })
    expect(prorationUsed()).toBe('none')
  })

  it('prorates once the first invoice has been cut', async () => {
    // The anchor is a fixed reference, not a moving period boundary, so it stops
    // being in the future the moment the first invoice goes out.
    mockSubscriptionsRetrieve.mockResolvedValue(subscriptionWith(Date.now() - 72 * HOUR))
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    await syncAccountQuantity('u1')

    expect(prorationUsed()).toBe('create_prorations')
  })

  it('lets reconciliation opt out even after the first invoice', async () => {
    // A drift is OUR defect. Back-charging a customer a partial month for it is
    // wrong, so the corrected quantity takes effect from the next invoice.
    mockSubscriptionsRetrieve.mockResolvedValue(subscriptionWith(Date.now() - 72 * HOUR))
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    await syncAccountQuantity('u1', { proration: 'none' })

    expect(prorationUsed()).toBe('none')
  })

  it('never invoices immediately', async () => {
    // `always_invoice` is the option that would charge on the spot, and it must
    // not appear: a payment fired mid-OAuth-redirect can fail, and a proration
    // below Stripe's minimum charge amount cannot be collected at all.
    mockSubscriptionsRetrieve.mockResolvedValue(subscriptionWith(Date.now() - HOUR))
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    await syncAccountQuantity('u1')

    expect(prorationUsed()).not.toBe('always_invoice')
  })

  it('touches nothing when the quantity already agrees', async () => {
    // What makes the nightly reconciliation free to run over every subscriber.
    mockSubscriptionsRetrieve.mockResolvedValue({
      ...subscriptionWith(Date.now() - HOUR),
      items: { data: [{ id: 'si_1', price: { id: 'price_account' }, quantity: 2 }] },
    })
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    const result = await syncAccountQuantity('u1', { proration: 'none' })

    expect(result).toEqual({ changed: false, reason: 'already_correct', quantity: 2 })
    expect(mockSubscriptionItemsUpdate).not.toHaveBeenCalled()
  })
})
