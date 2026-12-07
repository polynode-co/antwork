/**
 * Who sees Billing, and who `/billing` sends to the Stripe portal.
 *
 * The case that matters most is the first: free users carry
 * `subscriptionStatus: 'active'` with no subscription behind it, so a status
 * check alone shows them a link to a portal with nothing in it.
 */

import { hasBillingToManage, hasPlanPage, shouldLeavePlanSection } from '@/lib/billing/billing-portal-access'

describe('hasBillingToManage', () => {
  it('hides it from a free user whose record says active', () => {
    expect(hasBillingToManage({ subscriptionStatus: 'active', subscriptionId: '', stripeCustomerId: '' })).toBe(false)
  })

  it('hides it from a user who abandoned checkout (customer, no subscription)', () => {
    expect(hasBillingToManage({ subscriptionStatus: 'active', stripeCustomerId: 'cus_1', hasAccountSubscription: false })).toBe(false)
  })

  it('shows it to a per-account payer', () => {
    expect(hasBillingToManage({ stripeCustomerId: 'cus_1', hasAccountSubscription: true })).toBe(true)
  })

  it('shows it to a legacy subscriber, including one past due who must fix their card', () => {
    for (const status of ['active', 'trialing', 'past_due']) {
      expect(hasBillingToManage({ stripeCustomerId: 'cus_1', subscriptionId: 'sub_1', subscriptionStatus: status })).toBe(true)
    }
  })

  it('hides it once a legacy subscription is canceled', () => {
    expect(hasBillingToManage({ stripeCustomerId: 'cus_1', subscriptionId: 'sub_1', subscriptionStatus: 'canceled' })).toBe(false)
  })

  it('hides it with no subscription loaded', () => {
    expect(hasBillingToManage(null)).toBe(false)
  })
})

describe('the plans', () => {
  it('opens the portal for a Pro or Business payer', () => {
    for (const tier of ['builder', 'business']) {
      expect(hasBillingToManage({ stripeCustomerId: 'cus_1', plans: { tier } })).toBe(true)
    }
  })

  it('has nothing in the portal for a comp at a plan, which bills nothing', () => {
    expect(hasBillingToManage({ stripeCustomerId: 'cus_1', plans: { tier: 'scale', comped: true } })).toBe(false)
  })

  it('has nothing in the portal for Free or the trial', () => {
    for (const tier of ['free', 'trial']) {
      expect(hasBillingToManage({ stripeCustomerId: 'cus_1', plans: { tier } })).toBe(false)
    }
  })

  it('gives every plans user the plan page, paying or not', () => {
    expect(hasPlanPage({ billingModel: 'plans', plans: { tier: 'free' } })).toBe(true)
    expect(hasPlanPage({ billingModel: 'plans', plans: null })).toBe(false)
    expect(hasPlanPage({ billingModel: 'usage' })).toBe(false)
  })
})

describe('shouldLeavePlanSection', () => {
  // A copy cached before a new account's plan existed, and the fresh answer.
  const cachedNoPlan = { billingModel: 'plans', plans: null }
  const freshPlan = { billingModel: 'plans', plans: { tier: 'free' } }

  it('stays on the plan section when the fresh read has a plan page (the /billing loop)', async () => {
    const readFresh = jest.fn(async () => freshPlan)
    await expect(shouldLeavePlanSection(cachedNoPlan, readFresh)).resolves.toBe(false)
    expect(readFresh).toHaveBeenCalledTimes(1)
  })

  it('still sends a real non-plans account on to /billing', async () => {
    const usage = { billingModel: 'usage', stripeCustomerId: 'cus_1', hasAccountSubscription: true }
    await expect(shouldLeavePlanSection(usage, async () => usage)).resolves.toBe(true)
  })

  it('does not read again when the cached copy already has a plan page', async () => {
    const readFresh = jest.fn(async () => cachedNoPlan)
    await expect(shouldLeavePlanSection(freshPlan, readFresh)).resolves.toBe(false)
    expect(readFresh).not.toHaveBeenCalled()
  })

  it('goes nowhere without a subscription', async () => {
    await expect(shouldLeavePlanSection(null, async () => null)).resolves.toBe(false)
    await expect(shouldLeavePlanSection(cachedNoPlan, async () => null)).resolves.toBe(false)
  })
})
