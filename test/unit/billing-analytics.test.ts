/**
 * Revenue instrumentation.
 *
 * Nothing in the billing stack reported anything before this — not one of the
 * ten webhook handlers — so "do they pay" was unanswerable. Worse, **no person
 *
 * Most of these events will measure an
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

import {
  captureSubscriptionStarted,
  captureSubscriptionChanged,
  captureSubscriptionCancelled,
  capturePaymentFailed,
  syncPlanToPerson,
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
