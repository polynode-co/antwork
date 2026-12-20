import {
  PLANS,
  activeFoundingOfferEnd,
  activeBlackFridayOfferEnd,
  canTakeBlackFridayOffer,
  activeGraceEnd,
  isPaidPlan,
  paidPlanOf,
  publicPlanId,
  resolvePlanEntitlements,
} from './entitlements';
import { activeLaunchOfferEnd, launchOffer as configuredLaunchOffer } from './launch-offer';
import { activeHolidayOfferEnd, holidayOffer as configuredHolidayOffer } from './holiday-offer';
import { billingUrl } from './limit-reply';
import { buildOfferFacts, type OfferFacts } from './offer-facts';

/**
 * What an AI or an API caller needs to talk about the user's plan without
 * guessing: where to change it, what is time-limited, and what is already
 * scheduled. MCP `list_workspaces` returns it as `account.billing`, REST
 * `GET /api/v1/usage` as `billing`, from this one function.
 *
 * Only for users on the plans model; the caller decides that.
 */
export interface BillingContext {
  /** The plan page: upgrade, switch, cancel, claim the founding offer. */
  billingUrl: string;
  /** A paid plan's billing period. */
  interval?: 'month' | 'year';
  /** When a paid plan renews (or ends, if `cancelsAtPeriodEnd`). */
  renewsAt?: string;
  /** The paid plan moves to Free at `renewsAt`. */
  cancelsAtPeriodEnd?: true;
  /** A downgrade waiting for `renewsAt`: the plan and period it moves to. */
  scheduledChange?: { plan: string; interval: 'month' | 'year'; at: string | null };
  /**
   * The founding offer: `percentOff` off the first year of any yearly plan,
   * bought before `endsAt`. Only while the user can still take it (Free, a
   * trial, or a monthly plan; never comped or already yearly).
   */
  foundingOffer?: { percentOff: number; endsAt: string };
  /**
   * The launch offer (`LAUNCH_OFFER`, `launch-offer.ts`): the same
   * discount for everyone who can take it, until `endsAt`. Absent while the
   * user holds the founding offer, which a checkout takes first.
   */
  launchOffer?: { percentOff: number; endsAt: string };
  /**
   * The Black Friday offer (`PLANS.blackFridayOffer`, 2026-11-23 to 11-30):
   * the same discount for anyone not paying (Free or a trial). Absent while the
   * user holds the founding offer, which a checkout takes first.
   */
  blackFridayOffer?: { percentOff: number; endsAt: string };
  /**
   * The holiday sale (`holiday-offer.ts`, until 31 December): the same
   * discount on the first year of any yearly plan for anyone not paying (Free
   * or a trial). Monthly plans keep their price. Absent while the user holds
   * the founding offer, which a checkout takes first.
   */
  holidayOffer?: { percentOff: number; endsAt: string };
  /**
   * Users moved from the old model keep unlimited posts until then, when
   * Free's monthly limit (`postsPerMonthAfter`) starts.
   */
  unlimitedPostsUntil?: string;
  postsPerMonthAfter?: number;
  /**
   * Whichever of the offers above applies, priced for Pro with a yearly
   * checkout link (`offer-facts.ts`), so an AI can answer "how much is Pro?"
   * with the price the user would actually pay. Absent for payers and comps.
   */
  activeOffer?: OfferFacts;
}

const iso = (value: unknown): string | null => {
  if (value instanceof Date) return value.toISOString();
  const ms = (value as { toMillis?: () => number } | null)?.toMillis?.();
  return typeof ms === 'number' ? new Date(ms).toISOString() : null;
};

export function billingContext(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null,
  /** The workspace whose Settings open on Plan & billing; without one, `/billing` (which redirects). */
  workspaceId?: string | null
): BillingContext {
  const entitlements = resolvePlanEntitlements(user, nowMs, createdAtMs);
  const context: BillingContext = { billingUrl: billingUrl('mcp_account', { workspaceId }) };
  const paid = paidPlanOf(user);
  const interval = user?.proInterval === 'month' || user?.proInterval === 'year' ? user.proInterval : null;

  if (paid && !entitlements.comped) {
    if (interval) context.interval = interval;
    const renews = iso(user?.proCurrentPeriodEnd);
    if (renews) context.renewsAt = renews;
    if (user?.proCancelAtPeriodEnd === true) context.cancelsAtPeriodEnd = true;
    const scheduled = user?.proScheduledPlan;
    const scheduledInterval = user?.proScheduledInterval;
    if (isPaidPlan(scheduled) && (scheduledInterval === 'month' || scheduledInterval === 'year')) {
      context.scheduledChange = { plan: publicPlanId(scheduled), interval: scheduledInterval, at: renews };
    }
  }

  // Same rule as the plan page: the offer is shown to whoever can still take it.
  const offerOpen =
    !entitlements.comped &&
    (entitlements.tier === 'trial' ||
      entitlements.tier === 'free' ||
      (isPaidPlan(entitlements.tier) && interval === 'month'));
  const offerEnd = offerOpen ? activeFoundingOfferEnd(user, nowMs) : null;
  if (offerEnd !== null) {
    context.foundingOffer = { percentOff: PLANS.foundingOffer.percentOff, endsAt: new Date(offerEnd).toISOString() };
  }
  const blackFridayEnd =
    offerOpen && offerEnd === null && canTakeBlackFridayOffer(user) ? activeBlackFridayOfferEnd(nowMs) : null;
  if (blackFridayEnd !== null) {
    context.blackFridayOffer = {
      percentOff: PLANS.blackFridayOffer.percentOff,
      endsAt: new Date(blackFridayEnd).toISOString(),
    };
  }
  // Not paying (a monthly payer included) and not comped, as Black Friday.
  const holiday =
    offerOpen && offerEnd === null && blackFridayEnd === null && canTakeBlackFridayOffer(user) ? configuredHolidayOffer() : null;
  const holidayEnd = activeHolidayOfferEnd(nowMs, holiday);
  if (holiday && holidayEnd !== null) {
    context.holidayOffer = { percentOff: holiday.percentOff, endsAt: new Date(holidayEnd).toISOString() };
  }
  const launch =
    offerOpen && offerEnd === null && blackFridayEnd === null && !context.holidayOffer ? configuredLaunchOffer() : null;
  const launchEnd = activeLaunchOfferEnd(nowMs, launch);
  if (launch && launchEnd !== null) {
    context.launchOffer = { percentOff: launch.percentOff, endsAt: new Date(launchEnd).toISOString() };
  }

  const offer = context.foundingOffer
    ? { kind: 'founding' as const, ...context.foundingOffer }
    : context.blackFridayOffer
      ? { kind: 'black_friday' as const, ...context.blackFridayOffer }
      : context.holidayOffer
        ? { kind: 'holiday' as const, ...context.holidayOffer }
        : context.launchOffer
        ? { kind: 'launch' as const, ...context.launchOffer }
        : null;
  if (offer) context.activeOffer = buildOfferFacts(offer, 'builder', 'mcp_account');

  const graceEnd = entitlements.tier === 'free' ? activeGraceEnd(user, nowMs) : null;
  if (graceEnd !== null) {
    context.unlimitedPostsUntil = new Date(graceEnd).toISOString();
    context.postsPerMonthAfter = PLANS.free.postsPerMonth as number;
  }
  return context;
}
