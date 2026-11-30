/**
 * Revenue instrumentation.
 *
 * Nothing in the billing stack reported anything before this — not one of the
 * ten webhook handlers — so "do they pay" was unanswerable. Worse, **no person
 * carried a `plan`**, so no funnel anywhere could be split by paid vs free.
 *
 * Billing movements happen less often than sign-ups. The person properties are the half that pays off
 * immediately, and they are what these tests care most about.
 */

const captured: { event: string; properties: Record<string, unknown> }[] = []
const identified: { distinctId: string; properties: Record<string, unknown> }[] = []

jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(
    async (
      distinctId: string | undefined | null,
      event: string,
      properties?: Record<string, unknown>,
      person?: { set?: Record<string, unknown> }
    ) => {
      if (!distinctId) return
      captured.push({ event, properties: { ...properties, $set: person?.set } })
    }
  ),
  identifyServer: jest.fn(
    async (distinctId: string | undefined | null, properties: Record<string, unknown>) => {
      if (!distinctId) return
      identified.push({ distinctId, properties })
    }
  ),
}))

// The only collaborator that reaches Firestore. Unmocked, it made a real read:
// on a laptop that fails at once and falls back to the default, but inside
// Cloud Build the metadata server supplies credentials, so firebase-admin 14
// retried a live read until the test timed out (128s, 1 failed). These tests
// are about event shapes; the allowance is the free default, which is what
// the fallback returned everywhere it passed.
jest.mock('@/lib/billing/account-allowance-server', () => ({
  getAccountAllowance: jest.fn(async () => jest.requireActual('@/lib/plan-limits').FREE_ACCOUNT_ALLOWANCE),
}))
// The same trap one level down: `billingPersonProperties` reads the user
// document to tell per-account from plans users. A read that throws falls back
// to the per-account answer, which is what every event here is about.
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('no Firestore in unit tests')
  },
}))

import {
  captureSubscriptionStarted,
  captureSubscriptionChanged,
  captureSubscriptionCancelled,
  capturePaymentFailed,
  syncPlanToPerson,
  captureAccountPaywallReached,
  captureAccountCheckoutStarted,
  captureAccountBillingActivated,
  captureAccountCheckoutAbandoned,
} from '@/lib/billing-analytics'
import { EVENTS } from '@/lib/events'

describe('billing analytics', () => {
  beforeEach(() => {
    captured.length = 0
    identified.length = 0
  })

  it('puts the plan on the person, not only on the event', async () => {
    // The whole point: a funnel has to be splittable by tier, which only works
    // if the person carries it.
    await captureSubscriptionStarted({
      userId: 'uid-1',
      plan: 'pro',
      subscriptionStatus: 'active',
      interval: 'month',
    })

    expect(captured[0].event).toBe(EVENTS.SUBSCRIPTION_STARTED)
    expect(captured[0].properties.$set).toEqual({ plan: 'pro', subscription_status: 'active' })
  })

  it('distinguishes a trial conversion from any other change', async () => {
    // Trial-to-paid is the number that decides pricing. Summed together with
    // downgrades and past-due recoveries it answers nothing.
    await captureSubscriptionChanged({
      userId: 'uid-1',
      plan: 'pro',
      subscriptionStatus: 'active',
      fromPlan: 'pro',
      fromStatus: 'trialing',
      reason: 'trial_converted',
    })

    expect(captured[0].properties.reason).toBe('trial_converted')
    expect(captured[0].properties.from_status).toBe('trialing')
  })

  it('records the tier someone churned FROM, and drops them to free', async () => {
    await captureSubscriptionCancelled({ userId: 'uid-1', previousPlan: 'pro' })

    const [e] = captured
    expect(e.event).toBe(EVENTS.SUBSCRIPTION_CANCELLED)
    expect(e.properties.previous_plan).toBe('pro')
    // Their tier is now free whatever they were paying for before.
    expect(e.properties.$set).toEqual({ plan: 'free', subscription_status: 'canceled' })
  })

  it('separates involuntary churn from a retry that was already failing', async () => {
    await capturePaymentFailed({
      userId: 'uid-1',
      plan: 'pro',
      subscriptionStatus: 'past_due',
      becamePastDue: true,
    })
    await capturePaymentFailed({
      userId: 'uid-1',
      plan: 'pro',
      subscriptionStatus: 'past_due',
      becamePastDue: false,
    })

    expect(captured.map((c) => c.properties.became_past_due)).toEqual([true, false])
  })

  it('renewals update the person and emit NO event', async () => {
    // A renewal is the card being charged, not something the user did.
    // Emitting it would put "user absent, payment taken" into every activity
    // funnel and quietly inflate engagement.
    await syncPlanToPerson({ userId: 'uid-1', plan: 'pro', subscriptionStatus: 'active' })

    expect(captured).toHaveLength(0)
    expect(identified).toEqual([
      { distinctId: 'uid-1', properties: { plan: 'pro', subscription_status: 'active' } },
    ])
  })

  it('is a no-op without a user id', async () => {
    // Stripe customers can lack firebase_uid metadata; an unattributable
    // revenue event is worse than none because it inflates counts.
    await captureSubscriptionStarted({ userId: undefined, plan: 'pro' })
    await syncPlanToPerson({ userId: null, plan: 'pro' })

    expect(captured).toHaveLength(0)
    expect(identified).toHaveLength(0)
  })
})

/**
 * Per-account billing, the model the five helpers above never covered
 * because every webhook handler that reaches them returns early on a
 * per-account subscription.
 */
describe('per-account billing analytics', () => {
  beforeEach(() => {
    captured.length = 0
    identified.length = 0
  })

  it('marks the person paying only once they are past the allowance', async () => {
    // FREE_ACCOUNT_ALLOWANCE is 2, so two accounts is the free tier and costs
    // nothing. `plan` cannot answer "are they paying" under this model and
    // neither can holding a subscription — a user can hold one and be back
    // down to two accounts. Computed, never passed in.
    await captureAccountPaywallReached({
      userId: 'uid-1',
      platform: 'linkedin',
      adding: 1,
      billableAccounts: 2,
      allowance: 2,
    })
    expect((captured[0].properties.$set as Record<string, unknown>).is_paying).toBe(false)

    captured.length = 0
    await captureAccountPaywallReached({
      userId: 'uid-1',
      platform: 'linkedin',
      adding: 1,
      billableAccounts: 3,
      allowance: 2,
    })
    expect((captured[0].properties.$set as Record<string, unknown>).is_paying).toBe(true)
  })

  it('never writes plan from the per-account path', async () => {
    // A grandfathered user holds BOTH a plan subscription and a per-account
    // one, and their `plan` is paid for by the other subscription. Writing it
    // from here would overwrite a tier this flow knows nothing about — the
    // same hazard `webhook-processing.ts` guards in six places.
    await captureAccountCheckoutStarted({
      userId: 'uid-1',
      platform: 'x',
      trigger: 'oauth_callback',
      quantity: 1,
      billableAccounts: 3,
      pendingAccounts: 1,
      workspaceId: 'w1',
      checkoutSessionId: 'cs_1',
      stripeCustomerId: 'cus_1',
    })

    const set = captured[0].properties.$set as Record<string, unknown>
    expect(set).not.toHaveProperty('plan')
    expect(set.billing_model).toBe('usage')
  })

  it('captures the Stripe customer id, which is the warehouse join key', async () => {
    // The person→stripe.customer join is on EMAIL today, and a user document does not always
    // have one. This is the only place a
    // usage-billed user's Stripe customer is created, so it is the one point
    // the exact key can be captured.
    await captureAccountCheckoutStarted({
      userId: 'uid-1',
      platform: 'x',
      trigger: 'resume_banner',
      quantity: 2,
      billableAccounts: 4,
      pendingAccounts: 0,
      workspaceId: 'w1',
      checkoutSessionId: 'cs_9',
      stripeCustomerId: 'cus_9',
    })
    expect((captured[0].properties.$set as Record<string, unknown>).stripe_customer_id).toBe(
      'cus_9'
    )
  })

  it('is a no-op without a user id', async () => {
    await captureAccountPaywallReached({
      userId: null,
      adding: 1,
      billableAccounts: 3,
      allowance: 2,
    })
    expect(captured).toHaveLength(0)
  })

  it('separates a paid checkout from a silent add on an existing card', async () => {
    // These are the same outcome reached two ways, and the difference is the
    // whole reason `via` exists. The silent path returns the same redirect as
    // a free connect and, in Stripe, is a bare quantity bump indistinguishable
    // from the nightly reconcile repair.
    await captureAccountBillingActivated({
      userId: 'uid-1',
      via: 'checkout',
      trigger: 'webhook',
      platforms: ['linkedin', 'x'],
      accountsActivated: 2,
      billableAccounts: 4,
      isFirstPayment: true,
      isPayment: true,
      checkoutSessionId: 'cs_1',
    })
    await captureAccountBillingActivated({
      userId: 'uid-1',
      via: 'existing_subscription',
      trigger: 'oauth_callback',
      platforms: ['threads'],
      accountsActivated: 1,
      billableAccounts: 5,
      isFirstPayment: false,
      isPayment: true,
    })

    expect(captured.map((c) => c.event)).toEqual([
      EVENTS.ACCOUNT_BILLING_ACTIVATED,
      EVENTS.ACCOUNT_BILLING_ACTIVATED,
    ])
    expect(captured[0].properties.via).toBe('checkout')
    expect(captured[0].properties.is_first_payment).toBe(true)
    expect(captured[1].properties.via).toBe('existing_subscription')
    expect(captured[1].properties.is_first_payment).toBe(false)
    expect(captured[1].properties.checkout_session_id).toBeNull()
  })

  it('marks an activation nobody paid for, such as a paywall swap', async () => {
    // A swap frees a slot by disconnecting another account, so the parked one
    // goes live with nothing billed; without the flag it would read as a new customer.
    await captureAccountBillingActivated({
      userId: 'uid-1',
      via: 'existing_subscription',
      trigger: 'paywall_swap',
      platforms: ['tiktok'],
      accountsActivated: 1,
      billableAccounts: 2,
      isFirstPayment: false,
      isPayment: false,
    })
    expect(captured[0].properties.is_payment).toBe(false)
  })

  it('activation never writes plan either', async () => {
    await captureAccountBillingActivated({
      userId: 'uid-1',
      via: 'checkout',
      accountsActivated: 1,
      billableAccounts: 3,
      isFirstPayment: true,
      isPayment: true,
    })
    const set = captured[0].properties.$set as Record<string, unknown>
    expect(set).not.toHaveProperty('plan')
    expect(set.is_paying).toBe(true)
    expect(set.subscription_status).toBe('active')
  })

  it('abandonment writes no person properties', async () => {
    // Nothing about the person changed: they still are not paying, and their
    // seat count is whatever it already was. A `$set` here would restate stale
    // state on every abandonment and could overwrite a fresher value.
    await captureAccountCheckoutAbandoned({
      userId: 'uid-1',
      reason: 'expired',
      checkoutSessionId: 'cs_1',
      releasedAccounts: 2,
      platforms: ['x', 'linkedin'],
    })
    expect(captured[0].properties.$set).toBeUndefined()
    expect(captured[0].properties.released_accounts).toBe(2)
  })

  it('keeps the three abandonment reasons apart', async () => {
    // `swept` only happens when the expiry webhook never arrived, so a rising
    // share of it is a delivery problem, not a change in user behaviour.
    for (const reason of ['returned', 'expired', 'swept'] as const) {
      await captureAccountCheckoutAbandoned({ userId: 'uid-1', reason, releasedAccounts: 0 })
    }
    expect(captured.map((c) => c.properties.reason)).toEqual(['returned', 'expired', 'swept'])
  })

  /**
   * THE design rule, made executable.
   *
   * Stripe's warehouse is synced into this project and is authoritative for
   * money. Restating an amount here creates a second set of revenue numbers
   * that drift from the invoices, and drift is worse than absence because both
   * look plausible. This fails the first time someone helpfully adds
   * `amount_usd` to a billing event.
   */
  it('carries no money on any per-account event', async () => {
    await captureAccountPaywallReached({
      userId: 'uid-1',
      platform: 'linkedin',
      adding: 1,
      billableAccounts: 3,
      allowance: 2,
    })
    await captureAccountCheckoutStarted({
      userId: 'uid-1',
      platform: 'linkedin',
      trigger: 'account_select',
      quantity: 1,
      billableAccounts: 3,
      pendingAccounts: 1,
      workspaceId: 'w1',
      checkoutSessionId: 'cs_1',
      stripeCustomerId: 'cus_1',
    })
    await captureAccountBillingActivated({
      userId: 'uid-1',
      via: 'checkout',
      accountsActivated: 1,
      billableAccounts: 3,
      isFirstPayment: true,
      isPayment: true,
    })
    await captureAccountCheckoutAbandoned({
      userId: 'uid-1',
      reason: 'expired',
      releasedAccounts: 1,
    })

    const forbidden = /amount|mrr|arr|revenue|price|total|currency|cents/i
    expect(captured.length).toBeGreaterThan(0)
    for (const { event, properties } of captured) {
      const keys = [
        ...Object.keys(properties),
        ...Object.keys((properties.$set as Record<string, unknown>) ?? {}),
      ]
      const offenders = keys.filter((k) => forbidden.test(k))
      expect({ event, offenders }).toEqual({ event, offenders: [] })
    }
  })
})
