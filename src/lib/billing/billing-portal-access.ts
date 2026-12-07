import { isPaidPlan } from './entitlements'

/**
 * Does this user have anything for the Stripe customer portal to show?
 *
 * Decides both whether the Billing menu item appears and where `/billing`
 * sends someone. They must agree: a link shown to someone the route then
 * bounces elsewhere is the dead end this replaces. Free users used to click
 * Billing and land back on Connections with no word about billing (a prd
 * session on 2026-10-11 did exactly that, then left).
 *
 * `subscriptionStatus` alone is not the test. Free users carry `subscriptionStatus: 'active'`
 * too, and none of them has a `subscriptionId`. A payer is one of:
 *
 *  - per-account billing with a card on file (`hasAccountSubscription`)
 *  - a legacy plan subscription that can still be billed. `past_due` is
 *    included on purpose: updating the card is the one thing that user has to
 *    do, and the portal is the only place to do it.
 */
export interface BillingPortalSubject {
  stripeCustomerId?: string | null
  subscriptionId?: string | null
  subscriptionStatus?: string | null
  hasAccountSubscription?: boolean
  billingModel?: string | null
  /** The plans summary; its tier names a paid plan once there is one, unless `comped`. */
  plans?: { tier?: string; comped?: boolean } | null
  /**
   * The deployment runs with billing off (`billing-off.ts`): no plan page,
   * portal, invoices or checkout for anyone.
   */
  billingOff?: boolean
}

const BILLABLE_PLAN_STATUSES = new Set(['active', 'trialing', 'past_due'])

export function hasBillingToManage(subscription: BillingPortalSubject | null | undefined): boolean {
  if (!subscription?.stripeCustomerId || subscription.billingOff) return false
  if (subscription.hasAccountSubscription) return true
  // A paid plan, live (the summary resolves `past_due` as still paid). A comp
  // at a plan reads as that plan but bills nothing.
  if (isPaidPlan(subscription.plans?.tier) && subscription.plans?.comped !== true) return true
  return (
    Boolean(subscription.subscriptionId) &&
    BILLABLE_PLAN_STATUSES.has(subscription.subscriptionStatus ?? '')
  )
}

/**
 * Whether `/billing` is the in-app plan page rather than a hop to the portal:
 * anyone on the Free / Pro / Business plans, paying or not, since Free
 * and trial users are the ones who most need to see their limits.
 */
export function hasPlanPage(subscription: BillingPortalSubject | null | undefined): boolean {
  return subscription?.billingModel === 'plans' && Boolean(subscription.plans) && !subscription.billingOff
}

/**
 * Whether the Plan & billing section of Settings should send this person on
 * to `/billing` (the portal or Connections) because they have no plan page.
 *
 * The section reads the app shell's copy of the subscription, which is cached
 * for the session; `/billing` reads a fresh one. When the two disagree (a
 * copy taken before a new account's plan was set up, still cached), sending
 * the person to `/billing` on the cached copy loops: `/billing` sees the plan
 * page and sends them straight back. So a cached "no plan page" is only acted
 * on once a fresh read (`readFresh`, which also updates the shell's copy)
 * agrees. If that read fails, `readFresh` answers the copy it still holds, and
 * the person goes on to `/billing` as before: `/billing` reads for itself.
 */
export async function shouldLeavePlanSection(
  cached: BillingPortalSubject | null | undefined,
  readFresh: () => Promise<BillingPortalSubject | null | undefined>
): Promise<boolean> {
  if (!cached || hasPlanPage(cached)) return false
  const fresh = await readFresh()
  return Boolean(fresh) && !hasPlanPage(fresh)
}
