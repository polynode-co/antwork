/**
 * One customer, one per-account subscription. Forever.
 *
 * THE DEFECT THIS LOCKS DOWN, observed in dev on 2026-08-27: a user connected a
 * 3rd account, paid $5 at quantity 1, then connected a 4th and was sent to
 * Checkout again — creating a SECOND subscription at quantity 2 beside the
 * first. Two subscriptions on one customer, 60 seconds apart, billing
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

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: jest.fn(() => ({ seconds: 0 })) }, FieldValue: { delete: jest.fn(() => 'DELETE') } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn(() => ({
      doc: jest.fn(() => ({
        get: jest.fn(async () => ({ exists: true, data: () => userDocData })),
      })),
    })),
  })),
}))

jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: jest.fn(async () => 4),
  countPendingAccounts: jest.fn(async () => 0),
}))
jest.mock('@/lib/usage-price-ids', () => ({
  getAccountPriceId: jest.fn(() => 'price_account'),
  isAccountPriceConfigured: jest.fn(() => true),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
const mockCaptureCheckoutStarted = jest.fn()
jest.mock('@/lib/billing-analytics', () => ({
  captureAccountCheckoutStarted: (...args: unknown[]) => mockCaptureCheckoutStarted(...args),
}))
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: { getOrCreateStripeCustomer: jest.fn(async () => 'cus_test') },
}))

import Stripe from 'stripe'
import {
  createAccountCheckoutSession,
  DuplicateAccountSubscriptionError,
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
    platform: 'linkedin',
    trigger: 'account_select' as const,
  }

  it('refuses to open a second subscription for the same user', async () => {
    mockSubscriptionsRetrieve.mockResolvedValue(LIVE)
    await expect(createAccountCheckoutSession(input)).rejects.toBeInstanceOf(
      DuplicateAccountSubscriptionError
    )
    expect(mockCheckoutCreate).not.toHaveBeenCalled()
  })

  it('bills a full period the moment they subscribe', async () => {
    userDocData = { email: 'u@test.com' }
    await createAccountCheckoutSession(input)
    const params = mockCheckoutCreate.mock.calls[0][0]

    // NO `billing_cycle_anchor`. An anchor to the 1st creates a stub period
    // between subscribing and the anchor that has to be priced, and every
    // answer is wrong: charge it and Checkout shows a different amount to every
    // customer; give it away and you have shipped an unadvertised trial of
    // 0-31 days depending on signup date; defer it and the first invoice
    // exceeds the advertised price. No anchor, no stub period.
    expect(params.subscription_data.billing_cycle_anchor).toBeUndefined()
    // Likewise no creation-time proration override — there is no partial period
    // left for it to act on.
    expect(params.subscription_data.proration_behavior).toBeUndefined()
    expect(params.payment_method_collection).toBe('always')
  })

  it('restricts Checkout to cards the endive way', async () => {
    userDocData = { email: 'u@test.com' }
    await createAccountCheckoutSession(input)
    const params = mockCheckoutCreate.mock.calls[0][0]
    // API 2026-09-30.endive answers 400 to `payment_method_types` on a
    // Checkout Session; `allowed_payment_method_types` is the replacement.
    expect(params.payment_method_types).toBeUndefined()
    expect(params.allowed_payment_method_types).toEqual(['card'])
  })

  it('prices every parked account, not the one it was handed', async () => {
    // THE DEFECT, from a real dev session on 2026-08-28. Two accounts
    // connected, then: park a 3rd and abandon checkout, park two Facebook
    // pages and abandon, park a 6th and abandon. Four now waiting. Clicking
    // "4 accounts waiting on payment" priced ONE, because resume-checkout
    // passes the single id its row was clicked on — while the webhook
    // activates every pending account regardless: one account was charged for
    // four, and the quantity was only corrected afterwards.
    userDocData = { email: 'u@test.com' }
    const quotaHelpers = jest.requireMock('@/lib/quota-helpers')
    quotaHelpers.countBillableAccounts.mockResolvedValueOnce(2)
    quotaHelpers.countPendingAccounts.mockResolvedValueOnce(4)

    await createAccountCheckoutSession({ ...input, pendingAccountIds: ['just-one'] })

    // 2 billable + 4 pending - 2 free = 4, not 1.
    expect(mockCheckoutCreate.mock.calls[0][0].line_items[0].quantity).toBe(4)
  })

  it('never prices below the ids it was given', async () => {
    // Belt and braces for the ordering: a caller that has not yet written its
    // parked rows would otherwise be counted as zero pending.
    userDocData = { email: 'u@test.com' }
    const quotaHelpers = jest.requireMock('@/lib/quota-helpers')
    quotaHelpers.countBillableAccounts.mockResolvedValueOnce(2)
    quotaHelpers.countPendingAccounts.mockResolvedValueOnce(0)

    await createAccountCheckoutSession({ ...input, pendingAccountIds: ['a', 'b', 'c'] })

    expect(mockCheckoutCreate.mock.calls[0][0].line_items[0].quantity).toBe(3)
  })

  it('keeps firebase_uid on both the session and the subscription', async () => {
    userDocData = { email: 'u@test.com' }
    await createAccountCheckoutSession(input)
    const params = mockCheckoutCreate.mock.calls[0][0]
    expect(params.metadata.firebase_uid).toBe('u1')
    expect(params.subscription_data.metadata.firebase_uid).toBe('u1')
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
    // Comments stripped first: the rationale block inside `subscription_data`
    // is longer than any fixed window, and a positional assertion that reads
    // prose is not testing the code.
    const code = subs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const block = code.slice(code.indexOf('subscription_data: {'))
    expect(block.slice(0, 300)).toContain('flow: ACCOUNT_BILLING_FLOW')
  })
})

/**
 * Proration.
 *
 * One rule, everywhere: a quantity change writes proration LINE ITEMS onto the
 * next invoice, so the customer pays for exactly the days an account was
 * connected. There is no partial-first-month special case to reason about,
 * because anniversary billing leaves no partial month to have one.
 */
describe('syncAccountQuantity proration', () => {
  const subscription = {
    id: 'sub_1',
    status: 'active',
    items: { data: [{ id: 'si_1', price: { id: 'price_account' }, quantity: 1 }] },
  }

  const prorationUsed = () => mockSubscriptionItemsUpdate.mock.calls[0][1].proration_behavior

  beforeEach(() => {
    mockSubscriptionsRetrieve.mockResolvedValue(subscription)
  })

  it('prorates a change by default', async () => {
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    const result = await syncAccountQuantity('u1')

    // `billable` rides along so disconnect and the activation emitters do not
    // re-read a count this function just took — a second read at a different
    // instant could disagree with the invoice it is describing.
    expect(result).toEqual({ changed: true, from: 1, to: 2, billable: 4 })
    expect(prorationUsed()).toBe('create_prorations')
  })

  it('lets reconciliation opt out', async () => {
    // A drift is OUR defect. Back-charging a customer a partial month for it is
    // wrong, so the corrected quantity takes effect from the next invoice.
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    await syncAccountQuantity('u1', { proration: 'none' })

    expect(prorationUsed()).toBe('none')
  })

  it('never invoices immediately', async () => {
    // `always_invoice` is the option that would charge on the spot, and it must
    // not appear: a payment fired mid-OAuth-redirect can fail, and a proration
    // below Stripe's minimum charge amount cannot be collected at all.
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    await syncAccountQuantity('u1')

    expect(prorationUsed()).not.toBe('always_invoice')
  })

  it('touches nothing when the quantity already agrees', async () => {
    // What makes the nightly reconciliation free to run over every subscriber.
    mockSubscriptionsRetrieve.mockResolvedValue({
      ...subscription,
      items: { data: [{ id: 'si_1', price: { id: 'price_account' }, quantity: 2 }] },
    })
    const { syncAccountQuantity } = require('@/lib/billing/account-subscription')

    const result = await syncAccountQuantity('u1', { proration: 'none' })

    expect(result).toEqual({
      changed: false,
      reason: 'already_correct',
      quantity: 2,
      billable: 4,
    })
    expect(mockSubscriptionItemsUpdate).not.toHaveBeenCalled()
  })
})

/**
 * The funnel's entry, and the reason `platform` and `trigger` are required.
 *
 * Nothing in the synced Stripe warehouse records a Checkout Session, so a
 * checkout the user abandons is invisible there. If this stops firing, the
 * whole per-account funnel loses its denominator and every conversion rate
 * silently reads 100%.
 */
describe('checkout funnel entry', () => {
  const input = {
    userId: 'u1',
    userEmail: 'u@test.com',
    pendingAccountIds: ['a1'],
    workspaceId: 'w1',
    platform: 'linkedin',
    trigger: 'account_select' as const,
  }

  beforeEach(() => {
    mockCaptureCheckoutStarted.mockClear()
    userDocData = { email: 'u@test.com' }
  })

  it('emits once per session created, carrying the caller trigger', async () => {
    const quotaHelpers = jest.requireMock('@/lib/quota-helpers')
    quotaHelpers.countBillableAccounts.mockResolvedValueOnce(2)
    quotaHelpers.countPendingAccounts.mockResolvedValueOnce(3)

    await createAccountCheckoutSession({ ...input, trigger: 'resume_banner' })

    expect(mockCaptureCheckoutStarted).toHaveBeenCalledTimes(1)
    expect(mockCaptureCheckoutStarted).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        platform: 'linkedin',
        trigger: 'resume_banner',
        checkoutSessionId: 'cs_1',
        stripeCustomerId: 'cus_test',
      })
    )
  })

  it('reports the seats being bought, not the ids it was handed', async () => {
    // Same rule the price follows: three parked accounts on a two-account
    // allowance is a quantity of three, whatever list the caller passed. An
    // event that disagreed with the invoice would be worse than none.
    const quotaHelpers = jest.requireMock('@/lib/quota-helpers')
    quotaHelpers.countBillableAccounts.mockResolvedValueOnce(2)
    quotaHelpers.countPendingAccounts.mockResolvedValueOnce(3)

    await createAccountCheckoutSession({ ...input, pendingAccountIds: ['just-one'] })

    const emitted = mockCaptureCheckoutStarted.mock.calls[0][0]
    expect(emitted.quantity).toBe(3)
    expect(emitted.quantity).toBe(mockCheckoutCreate.mock.calls[0][0].line_items[0].quantity)
  })

  it('does not fire when the money guard refuses', async () => {
    // A duplicate-subscription refusal is not a checkout start. Counting it
    // would invent funnel entries that never reached Stripe.
    //
    // Needs the stored id back: the describe's beforeEach clears it so the
    // other two cases can actually reach a checkout.
    userDocData = { email: 'u@test.com', accountSubscriptionId: 'sub_1' }
    mockSubscriptionsRetrieve.mockResolvedValue(LIVE)

    await expect(createAccountCheckoutSession(input)).rejects.toBeInstanceOf(
      DuplicateAccountSubscriptionError
    )
    expect(mockCaptureCheckoutStarted).not.toHaveBeenCalled()
  })
})
