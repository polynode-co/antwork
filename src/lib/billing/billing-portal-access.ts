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
