import { captureServer, identifyServer } from '@/lib/server-analytics'
import { billingPersonProperties } from '@/lib/billing/person-billing'
import { EVENTS } from '@/lib/events'
import type { EventName } from '@/lib/events'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { isPayingForAccounts } from '@/lib/billing/account-allowance'
import { getAccountAllowance } from '@/lib/billing/account-allowance-server'

/**
 * Which user action opened a checkout.
 *
 * Declared here rather than beside `createAccountCheckoutSession` because that
 * module imports this one, and the reverse would be a cycle.
 *
 * `oauth_callback`   a single-account connect ran past the allowance
 * `account_select`   a picker selection did, one or several at once
 * `resume_banner`    the user came back to accounts already parked unpaid
 * `paywall_prompt`   the user chose "add it" in `PaywallDialog`, right after an
 *                    OAuth connect parked the account (since 2026-10-17 the
 *                    callback no longer opens Checkout itself)
 * `paywall_swap`     the user chose "swap" there instead: one of their accounts
 *                    was disconnected and the parked one took its free slot
 */
export type AccountCheckoutTrigger =
  | 'oauth_callback'
  | 'account_select'
  | 'resume_banner'
  | 'paywall_prompt'
  | 'paywall_swap'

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
 * only fire on billing movements, which are rare next to sign-ups, and that is
 * fine — they cost nothing to carry and the alternative is discovering the gap
 * on the day a payment lands unmeasured.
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
  ctx: PlanContext & { becamePastDue: boolean; details?: PaymentFailedDetails | null }
): Promise<void> {
  const d = ctx.details
  await captureBilling(ctx, EVENTS.PAYMENT_FAILED, {
    became_past_due: ctx.becamePastDue,
    // Event properties only, never `$set`: on the plans model a per-account
    // subscription can sit next to the plan, and the person's plan fields are
    // written by `syncProSubscription`. The internal alert workflow reads
    // these from the event (`emails/lifecycle/payment-alert.ts`).
    ...(d
      ? {
          billing_model: d.billingModel,
          plan: d.plan,
          plan_id: d.planId,
          plan_name: d.planName,
          status: d.status,
          subscription_status: d.status,
          grace_ends_at: d.graceEndsAt,
        }
      : {}),
  })
}

/** What `payment_failed` says about the subscription that failed (`past-due-notices.ts` `paymentFailedFacts`). */
export type PaymentFailedDetails = {
  billingModel: 'plans' | 'legacy'
  plan: string
  planId: string
  planName: string
  /** The Stripe subscription status now, e.g. `past_due`. */
  status: string
  /** ISO time the grace ends and the account drops to Free's limits. */
  graceEndsAt: string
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

/**
 * Per-account billing — the current billing model.
 *
 * The five helpers above are the legacy plan path, and every webhook handler
 * that reaches them returns early on a per-account subscription. So none of
 * this was covered: the live money path emitted next to nothing, and a person
 * carried no plan at all.
 *
 * These carry NO money. Stripe's warehouse is synced into this project and is
 * authoritative for amounts; duplicating them here would create a second set of
 * revenue numbers that drift. `billable_accounts` is a seat count, not a charge.
 * `test/unit/billing-person-properties.test.ts` enforces that as a rule.
 */

/**
 * What billing knows about a person, on any movement.
 *
 * Written on free users too. A tier property that only exists for payers
 * cannot split a funnel — it just relabels the payers, who are the people you
 * already know about.
 */
type AccountPersonState = {
  /** Accounts the user is being billed for, allowance included. */
  billableAccounts: number
  /** Absent when the count could not be read; the event still goes out. */
  subscriptionStatus?: string | null
}

/**
 * Async because `is_paying` depends on the user's own allowance, which is a
 * document read. Worth the read: these fire a handful of times per user per
 * lifetime, and a comped account counted as a payer corrupts the one number
 * that says how many real payers there are.
 *
 * A missing `userId` cannot be looked up, so it takes the default allowance —
 * the same fallback `getAccountAllowance` uses on a failed read.
 */
async function accountPersonProperties(
  userId: string | undefined | null,
  state: AccountPersonState
): Promise<Record<string, unknown>> {
  const allowance = userId ? await getAccountAllowance(userId) : FREE_ACCOUNT_ALLOWANCE
  // `is_paying` is the one property that splits any funnel by paid/free in a
  // single click, without the reader having to know which billing model
  // applies. A usage user with two accounts pays nothing, so `plan` cannot
  // answer this and neither can the presence of a subscription.
  const properties: Record<string, unknown> = userId
    ? await billingPersonProperties(userId, state.billableAccounts, allowance)
    : {
        billing_model: 'usage',
        billable_accounts: state.billableAccounts,
        is_paying: isPayingForAccounts(state.billableAccounts, allowance),
      }
  if (state.subscriptionStatus) properties.subscription_status = state.subscriptionStatus
  return properties
}

/**
 * The allowance was crossed and a price was shown. Funnel step zero.
 *
 * Fires BEFORE the user has a Stripe customer — `createAccountCheckoutSession`
 * is where a non-paying user first gets one, and this precedes it. So a person
 * who sees the price and turns around leaves no trace in Stripe at all, and
 * this is the only record they were ever asked.
 *
 * Emitted from `checkSocialAccountLimit`, which is the single place the
 * decision is made, rather than from the callers that catch its error. Some of
 * those refuse instead of opening a checkout; the user was shown a boundary
 * either way, and that is what this counts.
 */
export async function captureAccountPaywallReached(ctx: {
  userId: string | undefined | null
  platform?: string | null
  adding: number
  billableAccounts: number
  allowance: number
}): Promise<void> {
  try {
    await captureServer(
      ctx.userId,
      EVENTS.ACCOUNT_PAYWALL_REACHED,
      {
        platform: ctx.platform ?? null,
        adding: ctx.adding,
        billable_accounts: ctx.billableAccounts,
        allowance: ctx.allowance,
      },
      { set: await accountPersonProperties(ctx.userId, { billableAccounts: ctx.billableAccounts }) }
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[billing-analytics] paywall capture failed', error)
  }
}

/**
 * A Stripe Checkout Session was created. The user is on their way to pay.
 *
 * There is no `checkout_session` table in the synced Stripe source, so a
 * session that is never completed produces no subscription, no invoice and no
 * charge — it is simply absent. This is the largest dark region in the flow.
 *
 * `platform` and `trigger` exist nowhere in Stripe at any time.
 *
 * `stripe_customer_id` goes onto the person because this is the only place a
 * usage-billed user's Stripe customer is created, which makes it the one point
 * where the warehouse join key can be captured. The existing join is on email,
 * and some production users have no email on their document.
 */
export async function captureAccountCheckoutStarted(ctx: {
  userId: string | undefined | null
  platform: string
  trigger: AccountCheckoutTrigger
  quantity: number
  billableAccounts: number
  pendingAccounts: number
  workspaceId?: string | null
  checkoutSessionId: string
  stripeCustomerId: string
}): Promise<void> {
  try {
    await captureServer(
      ctx.userId,
      EVENTS.ACCOUNT_CHECKOUT_STARTED,
      {
        platform: ctx.platform,
        trigger: ctx.trigger,
        quantity: ctx.quantity,
        billable_accounts: ctx.billableAccounts,
        pending_accounts: ctx.pendingAccounts,
        workspace_id: ctx.workspaceId ?? null,
        checkout_session_id: ctx.checkoutSessionId,
      },
      {
        set: {
          ...(await accountPersonProperties(ctx.userId, { billableAccounts: ctx.billableAccounts })),
          stripe_customer_id: ctx.stripeCustomerId,
        },
      }
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[billing-analytics] checkout-started capture failed', error)
  }
}

/**
 * Accounts became billable and the user is now paying for them.
 *
 * The terminal step, and it covers BOTH ways it happens:
 *
 *  - `checkout`              they paid, and the webhook activated everything
 *                            parked behind that session.
 *  - `existing_subscription` a card was already on file, so the account went
 *                            live with no checkout at all. This is the
 *                            frictionless half of the pricing model and it was
 *                            completely invisible: in the app it returns the
 *                            same 200 as a free-tier connect, and in Stripe it
 *                            is an unattributed quantity bump indistinguishable
 *                            from our own nightly reconcile repair.
 *
 * One event rather than two so the funnel has a single terminal step. `via`
 * separates them, `is_first_payment` picks out the moment a user became a
 * customer.
 *
 * `is_payment` says whether anyone was charged. The same step also covers
 * accounts that went live with nothing to bill: a comp, or a "swap" in the
 * paywall that freed a slot by disconnecting another account. Once a
 * swap read as a new paying customer; count revenue on `is_payment = true`.
 *
 * `plan` is deliberately NOT written. A grandfathered user holds both a plan
 * subscription and a per-account one, and their tier is paid for by the other
 * one — `webhook-processing.ts` guards that hazard in six places, and writing
 * it from here would overwrite a tier this flow knows nothing about.
 */
export async function captureAccountBillingActivated(ctx: {
  userId: string | undefined | null
  via: 'checkout' | 'existing_subscription'
  trigger?: AccountCheckoutTrigger | 'webhook'
  platforms?: string[]
  accountsActivated: number
  billableAccounts: number
  isFirstPayment: boolean
  /** False when the allowance already covered the accounts and Stripe was not touched. */
  isPayment: boolean
  checkoutSessionId?: string | null
}): Promise<void> {
  try {
    await captureServer(
      ctx.userId,
      EVENTS.ACCOUNT_BILLING_ACTIVATED,
      {
        via: ctx.via,
        trigger: ctx.trigger ?? null,
        platforms: ctx.platforms ?? null,
        accounts_activated: ctx.accountsActivated,
        billable_accounts: ctx.billableAccounts,
        is_first_payment: ctx.isFirstPayment,
        is_payment: ctx.isPayment,
        checkout_session_id: ctx.checkoutSessionId ?? null,
      },
      {
        set: await accountPersonProperties(ctx.userId, {
          billableAccounts: ctx.billableAccounts,
          subscriptionStatus: 'active',
        }),
      }
    )
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[billing-analytics] activation capture failed', error)
  }
}

/**
 * A checkout was opened and never paid for.
 *
 * Three ways it happens, and none of them leaves anything in Stripe:
 *
 *  - `returned`  the user came back through the cancel URL. Observable ONLY in
 *                the browser — Stripe emits nothing when someone presses back —
 *                and it arrives seconds after the decision rather than a day
 *                later. Lossy behind ad blockers, which is why the other two
 *                exist.
 *  - `expired`   Stripe expired the session, ~24h later.
 *  - `swept`     the nightly reconciler released accounts parked past 48h,
 *                backstopping an `expired` webhook that never arrived.
 *
 * Before this event the only trace of any of it was a console.log. Also the
 * only measure of how much OAuth work gets thrown away:
 * `releasedAccounts` accounts had their tokens taken and discarded unused.
 *
 * No person properties. Nothing about the person changed — they still are not
 * paying, and `billable_accounts` is whatever it already was.
 */
export async function captureAccountCheckoutAbandoned(ctx: {
  userId: string | undefined | null
  reason: 'returned' | 'expired' | 'swept'
  checkoutSessionId?: string | null
  releasedAccounts: number
  platforms?: string[]
  hoursPending?: number | null
}): Promise<void> {
  try {
    await captureServer(ctx.userId, EVENTS.ACCOUNT_CHECKOUT_ABANDONED, {
      reason: ctx.reason,
      checkout_session_id: ctx.checkoutSessionId ?? null,
      released_accounts: ctx.releasedAccounts,
      platforms: ctx.platforms ?? null,
      hours_pending: ctx.hoursPending ?? null,
    })
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[billing-analytics] abandonment capture failed', error)
  }
}
