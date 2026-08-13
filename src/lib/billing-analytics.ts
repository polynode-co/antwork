import { captureServer, identifyServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import type { EventName } from '@/lib/events'

/**
 * Revenue signals, from the Stripe webhook.
 *
 * Nothing in the billing stack reported anything before this: not the ten
 * handlers in `webhook-processing.ts`, not the checkout button, not the billing
 * page. So "do they pay" was unanswerable, and — worse — **no person carried a
 * `plan` at all**, which meant no funnel anywhere could be split by tier. So people carried
 * no plan.
 *
 * The webhook is the right owner precisely because it does not need the user to
 * open a page for the value to become correct. A browser-side `$set` is only
 * accurate for people who happen to visit after their plan changes.
 *
 * Person properties are the immediately valuable half. The events themselves
 * measure an empty set at first, and that is fine —
 * they cost nothing to carry and the alternative is discovering the gap on the
 * day it matters.
 */

type PlanContext = {
  userId: string | undefined | null
  plan?: string | null
  subscriptionStatus?: string | null
}

/**
 * `$set` the tier onto the person, with or without an accompanying event.
 *
 * Every revenue helper below routes through this, so a person's plan is
 * refreshed on any billing movement — including renewals, which emit no event.
 */
async function captureBilling(
  ctx: PlanContext,
  event: EventName,
  properties?: Record<string, unknown>
): Promise<void> {
  try {
    const set: Record<string, unknown> = {}
    if (ctx.plan) set.plan = ctx.plan
    if (ctx.subscriptionStatus) set.subscription_status = ctx.subscriptionStatus

    await captureServer(
      ctx.userId,
      event,
      { plan: ctx.plan ?? null, subscription_status: ctx.subscriptionStatus ?? null, ...properties },
      Object.keys(set).length ? { set } : undefined
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    // A failed capture must never fail a webhook: Stripe retries on a non-2xx,
    // and a retried subscription write is a real problem where a missing event
    // is not.
    console.error('[billing-analytics] capture failed', event, error)
  }
}

export async function captureSubscriptionStarted(
  ctx: PlanContext & { isTrial?: boolean; interval?: string | null }
): Promise<void> {
  await captureBilling(ctx, EVENTS.SUBSCRIPTION_STARTED, {
    is_trial: ctx.isTrial ?? false,
    interval: ctx.interval ?? null,
  })
}

/**
 * A plan or trial-state movement.
 *
 * `reason` separates the three things this covers, because they mean opposite
 * things to the business: a trial converting is the number that decides
 * pricing, a downgrade is a retention signal, and a past-due recovery is
 * neither.
 */
export async function captureSubscriptionChanged(
  ctx: PlanContext & {
    fromPlan?: string | null
    fromStatus?: string | null
    reason: 'upgrade' | 'downgrade' | 'trial_converted' | 'past_due' | 'recovered' | 'changed'
  }
): Promise<void> {
  await captureBilling(ctx, EVENTS.SUBSCRIPTION_CHANGED, {
    from_plan: ctx.fromPlan ?? null,
    from_status: ctx.fromStatus ?? null,
    reason: ctx.reason,
  })
}

export async function captureSubscriptionCancelled(
  ctx: PlanContext & { previousPlan?: string | null }
): Promise<void> {
  await captureBilling(
    // The person's tier after cancellation is free, whatever they were paying
    // for before. `previous_plan` is what carries the churn detail.
    { ...ctx, plan: 'free', subscriptionStatus: 'canceled' },
    EVENTS.SUBSCRIPTION_CANCELLED,
    { previous_plan: ctx.previousPlan ?? null }
  )
}

/**
 * Involuntary churn. Distinct from a cancellation: the user did not choose
 * this, so it is recoverable and worth a different response.
 */
export async function capturePaymentFailed(
  ctx: PlanContext & { becamePastDue: boolean }
): Promise<void> {
  await captureBilling(ctx, EVENTS.PAYMENT_FAILED, {
    became_past_due: ctx.becamePastDue,
  })
}

/**
 * Refresh the person's tier with NO event attached.
 *
 * Used by renewals. The tier must stay current, but a renewal is not something
 * the user did — attaching it to an event would drop "card was charged, user
 * absent" into every activity funnel. `identifyServer` writes the person
 * without producing an event at all.
 */
export async function syncPlanToPerson(ctx: PlanContext): Promise<void> {
  const properties: Record<string, unknown> = {}
  if (ctx.plan) properties.plan = ctx.plan
  if (ctx.subscriptionStatus) properties.subscription_status = ctx.subscriptionStatus
  await identifyServer(ctx.userId, properties)
}
