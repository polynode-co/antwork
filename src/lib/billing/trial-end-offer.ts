import { PLANS, activePersonalOffer, isComped, millis, trialEnd, trialPlanOf, type PaidPlan } from './entitlements';
import { planPrice, type PlanCurrency } from './currency';
import { getTrialOfferCouponId } from './plans-price-ids';

/**
 * The trial's first-month offer: a discount on the first month of a monthly
 * Pro or Business plan, for someone on a no-card trial who has published at
 * least one post. It opens `OPENS_BEFORE_END_MS` before the trial's real end
 * (which already counts the review bonus days) and closes
 * `CLOSES_AFTER_END_MS` after it, so someone who comes back after the "trial
 * ended" email can still take it. Once per account: anyone who has paid
 * before, or redeemed it (`trialOfferRedeemedAt`), is out, and the trial
 * happens once, so the window does too.
 *
 * The Stripe coupon (`duration: once`) is per environment, like the price
 * ids: `trialOffer.couponId` in `config/stripe/plans-price-ids.<env>.json`,
 * written by the infrastructure repo. Missing, there is no offer anywhere.
 * Its `applies_to` is the product, so only a monthly checkout ever gets it
 * (`createProCheckoutSession`), and once per account. The percentage is the
 * coupon's own (`trial-end-offer-server.ts` reads it), so the banner, the
 * emails and Checkout can never disagree.
 *
 * It runs next to the yearly offers: the banner and the emails show the
 * yearly path alongside, which keeps its own offer. A discount granted by
 * hand (`personalOffer`) on a monthly plan wins over it.
 */

/** What `pro_checkout_started` and `pro_subscribed` say (`offer`) when the coupon went on. */
export const TRIAL_END_MONTHLY_OFFER_KIND = 'trial_end_monthly';

/** The plans the offer discounts, monthly only. */
export const TRIAL_END_OFFER_PLANS: readonly PaidPlan[] = ['builder', 'business'];

/** The plan the banner and the emails quote: the trial's, when the offer discounts it, else Pro. */
export function trialOfferPlan(user: Record<string, unknown> | undefined): PaidPlan {
  const plan = trialPlanOf(user);
  return TRIAL_END_OFFER_PLANS.includes(plan) ? plan : 'builder';
}

const HOUR = 3_600_000;
/** The window opens this long before the trial ends: its last 2 days. */
export const OPENS_BEFORE_END_MS = 48 * HOUR;
/** And closes this long after. */
export const CLOSES_AFTER_END_MS = 48 * HOUR;

/** The user-document field that records the redemption, set when the discounted subscription goes live. */
export const TRIAL_OFFER_REDEEMED_FIELD = 'trialOfferRedeemedAt';

/** The coupon's id for this environment (`plans-price-ids.<env>.json`), or `null` when there is none (and so no offer). */
export function trialOfferCouponId(): string | null {
  return getTrialOfferCouponId();
}

/** The coupon's id and percentage, as Stripe holds it. */
export interface TrialEndMonthlyOfferConfig {
  couponId: string;
  percentOff: number;
}

/** The offer one person gets: its coupon, percentage and window. */
export interface TrialEndMonthlyOffer {
  kind: typeof TRIAL_END_MONTHLY_OFFER_KIND;
  couponId: string;
  percentOff: number;
  /** Epoch ms: when the window opened. */
  startsAt: number;
  /** Epoch ms: the deadline, `CLOSES_AFTER_END_MS` after the trial's end. */
  endsAt: number;
  /** Epoch ms: the trial's end. */
  trialEndsAt: number;
}

/**
 * Ever had a paid subscription (live, cancelled or ended): the offer is for
 * a first payment only. `proSubscriptionId` stays on the user after the plan
 * ends; `proPlanEndedAt` marks a plan that did.
 */
export function hasEverPaid(user: Record<string, unknown> | undefined): boolean {
  return (typeof user?.proSubscriptionId === 'string' && user.proSubscriptionId !== '') || millis(user?.proPlanEndedAt) !== null;
}

/** Took the offer already: the one redemption an account gets. */
export function hasRedeemedTrialOffer(user: Record<string, unknown> | undefined): boolean {
  return millis(user?.[TRIAL_OFFER_REDEEMED_FIELD]) !== null;
}

/** The window around a trial that ends at `trialEndMs`. */
export function trialOfferWindow(trialEndMs: number): { startsAt: number; endsAt: number } {
  return { startsAt: trialEndMs - OPENS_BEFORE_END_MS, endsAt: trialEndMs + CLOSES_AFTER_END_MS };
}

/**
 * Why someone gets the offer now, or why not. `hasPublished` is the one fact
 * the user document does not hold (a post count); pass `true` to ask
 * everything else first.
 */
export type TrialOfferEligibility =
  | 'eligible'
  | 'no_coupon'
  | 'no_trial'
  | 'paid'
  | 'comped'
  | 'redeemed'
  | 'personal_offer'
  | 'not_open'
  | 'closed'
  | 'no_published_post';

export function trialOfferEligibility(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  hasPublished: boolean,
  couponId: string | null = trialOfferCouponId()
): TrialOfferEligibility {
  if (!couponId) return 'no_coupon';
  if (!user) return 'no_trial';
  if (isComped(user)) return 'comped';
  if (hasEverPaid(user)) return 'paid';
  if (hasRedeemedTrialOffer(user)) return 'redeemed';
  // Only a stored trial counts: someone who never had one has no window.
  const end = trialEnd(user);
  if (end === null) return 'no_trial';
  const { startsAt, endsAt } = trialOfferWindow(end);
  if (nowMs < startsAt) return 'not_open';
  if (nowMs >= endsAt) return 'closed';
  if (activePersonalOffer(user, 'month', nowMs) !== null) return 'personal_offer';
  if (!hasPublished) return 'no_published_post';
  return 'eligible';
}

/**
 * This person's offer at `nowMs` with the coupon `config`, or `null`: see
 * `trialOfferEligibility`.
 */
export function trialEndMonthlyOfferFor(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  config: TrialEndMonthlyOfferConfig | null,
  hasPublished: boolean
): TrialEndMonthlyOffer | null {
  if (!config || trialOfferEligibility(user, nowMs, hasPublished, config.couponId) !== 'eligible') return null;
  const end = trialEnd(user)!;
  return {
    kind: TRIAL_END_MONTHLY_OFFER_KIND,
    couponId: config.couponId,
    percentOff: config.percentOff,
    ...trialOfferWindow(end),
    trialEndsAt: end,
  };
}

/** A plan's first month with the offer, in `currency` (cents rounded): what the banner and Plan & billing quote. */
export function monthlyOfferPrice(percentOff: number, currency: PlanCurrency, plan: PaidPlan = 'builder'): number {
  return Math.round(planPrice(plan, 'month', currency) * (100 - percentOff)) / 100;
}

/** A plan's first month with the offer, and its list price, in USD (the emails quote Pro). */
export function trialEndOfferPrices(percentOff: number, plan: PaidPlan = 'builder'): { priceUsd: number; fullUsd: number } {
  return { priceUsd: monthlyOfferPrice(percentOff, 'usd', plan), fullUsd: PLANS[plan].monthlyUsd };
}
