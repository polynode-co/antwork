import { PLANS, activePersonalOffer, isComped, millis, trialEnd, trialPlanOf, type PaidPlan } from './entitlements';
import { planPrice, type PlanCurrency } from './currency';
import { getTrialOfferCouponId } from './plans-price-ids';

/**
 * The trial-end offers: for someone on a no-card trial, a discount on the
 * first month of a monthly Pro or Business plan (`trial_end_monthly`), and
 * next to it a discount on the first year of any yearly plan
 * (`trial_end_yearly`). The person picks one. Both open
 * `OPENS_BEFORE_END_MS` before the trial's real end (which already counts the
 * review bonus days) and close `CLOSES_AFTER_END_MS` after it, so someone who
 * comes back after the "trial ended" email can still take one. Once per
 * account: anyone who has paid before, or redeemed either
 * (`trialOfferRedeemedAt`), is out, and the trial happens once, so the window
 * does too. Every trial gets them, whether or not it published anything.
 *
 * The monthly coupon (`duration: once`) is per environment, like the price
 * ids: `trialOffer.couponId` in `config/stripe/plans-price-ids.<env>.json`,
 * written by the infrastructure repo. Missing, there is no monthly offer.
 * Only a monthly checkout ever gets it (`createProCheckoutSession`).
 *
 * The yearly coupon is `trialEndYearlyOffer.couponId` in `plans.json`, the
 * launch offer's terms (50% off the first year, the founding coupon), and a
 * runtime setting overrides it like `LAUNCH_OFFER`, so it is switched off or
 * to another coupon (another percentage) without a deploy:
 * `TRIAL_END_YEARLY_OFFER` holds `{"enabled": false}` or
 * `{"couponId": "<Stripe coupon id>"}`. Off (or malformed), there is no
 * yearly offer, and the yearly path keeps any offer of its own (founding,
 * Black Friday, launch) or its list price. The coupon must be
 * `duration: once`, so on a yearly price it is the first year.
 *
 * Either percentage is the coupon's own (`trial-end-offer-server.ts` reads
 * it), so the banner, the emails and Checkout can never disagree. A discount
 * granted by hand (`personalOffer`) for the same period wins over it.
 */

/** What `pro_checkout_started` and `pro_subscribed` say (`offer`) when the coupon went on. */
export const TRIAL_END_MONTHLY_OFFER_KIND = 'trial_end_monthly';
/** The same, when the trial-end yearly coupon went on. */
export const TRIAL_END_YEARLY_OFFER_KIND = 'trial_end_yearly';

export type TrialEndOfferKind = typeof TRIAL_END_MONTHLY_OFFER_KIND | typeof TRIAL_END_YEARLY_OFFER_KIND;

/** A subscription's `metadata.offer` (or any value) is one of the trial-end offers. */
export function isTrialEndOfferKind(value: unknown): value is TrialEndOfferKind {
  return value === TRIAL_END_MONTHLY_OFFER_KIND || value === TRIAL_END_YEARLY_OFFER_KIND;
}

/** The period each offer discounts. */
export const TRIAL_END_OFFER_INTERVAL: Record<TrialEndOfferKind, 'month' | 'year'> = {
  trial_end_monthly: 'month',
  trial_end_yearly: 'year',
};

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

/** The monthly coupon's id for this environment (`plans-price-ids.<env>.json`), or `null` when there is none (and so no monthly offer). */
export function trialOfferCouponId(): string | null {
  return getTrialOfferCouponId();
}

let warnedForYearly: string | null = null;

/** The yearly coupon in the code's config (`plans.json`), used when `TRIAL_END_YEARLY_OFFER` does not name one. */
export const DEFAULT_TRIAL_END_YEARLY_COUPON: string | null = PLANS.trialEndYearlyOffer?.couponId?.trim() || null;

/**
 * The yearly coupon's id, or `null` when the yearly offer is off. Without
 * `TRIAL_END_YEARLY_OFFER` (`raw`) it is the config's coupon
 * (`DEFAULT_TRIAL_END_YEARLY_COUPON`); the setting switches it off
 * (`{"enabled": false}`) or to another coupon (`{"couponId": "..."}`). A
 * malformed setting means no yearly offer, warned once.
 */
export function trialEndYearlyCouponId(
  raw: string | undefined = process.env.TRIAL_END_YEARLY_OFFER,
  fallback: string | null = DEFAULT_TRIAL_END_YEARLY_COUPON
): string | null {
  if (!raw || !raw.trim()) return fallback;
  let value: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    value = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    // error-reporting: log-only — a malformed setting means no offer; warned once below.
    value = null;
  }
  const couponId = value?.couponId === undefined ? fallback : typeof value.couponId === 'string' ? value.couponId.trim() : '';
  if (!value || !couponId || (value.enabled !== undefined && typeof value.enabled !== 'boolean')) {
    if (warnedForYearly !== raw) {
      warnedForYearly = raw;
      console.warn('[billing] TRIAL_END_YEARLY_OFFER is set but not a valid offer; there is no trial-end yearly offer');
    }
    return null;
  }
  return value.enabled === false ? null : couponId;
}

/** The coupon id of `kind` in this environment, or `null` when that offer is off. */
export function trialEndCouponIdFor(kind: TrialEndOfferKind): string | null {
  return kind === TRIAL_END_YEARLY_OFFER_KIND ? trialEndYearlyCouponId() : trialOfferCouponId();
}

/** A coupon's id and percentage, as Stripe holds it. */
export interface TrialEndOfferConfig {
  couponId: string;
  percentOff: number;
}

/** The offer one person gets: its coupon, percentage and window. */
export interface TrialEndOffer<K extends TrialEndOfferKind = TrialEndOfferKind> {
  kind: K;
  couponId: string;
  percentOff: number;
  /** Epoch ms: when the window opened. */
  startsAt: number;
  /** Epoch ms: the deadline, `CLOSES_AFTER_END_MS` after the trial's end. */
  endsAt: number;
  /** Epoch ms: the trial's end. */
  trialEndsAt: number;
}
export type TrialEndMonthlyOffer = TrialEndOffer<typeof TRIAL_END_MONTHLY_OFFER_KIND>;
export type TrialEndYearlyOffer = TrialEndOffer<typeof TRIAL_END_YEARLY_OFFER_KIND>;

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

/** Why someone gets an offer now, or why not. */
export type TrialOfferEligibility =
  | 'eligible'
  | 'no_coupon'
  | 'no_trial'
  | 'paid'
  | 'comped'
  | 'redeemed'
  | 'personal_offer'
  | 'not_open'
  | 'closed';

/**
 * Whether this person can take the offer for `interval` (the monthly one
 * unless told otherwise) at `nowMs`, all from the user document.
 */
export function trialOfferEligibility(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  couponId: string | null = trialOfferCouponId(),
  interval: 'month' | 'year' = 'month'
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
  if (activePersonalOffer(user, interval, nowMs) !== null) return 'personal_offer';
  return 'eligible';
}

/**
 * This person's offer of `kind` at `nowMs` with the coupon `config`, or
 * `null`: see `trialOfferEligibility`.
 */
export function trialEndOfferFor<K extends TrialEndOfferKind>(
  kind: K,
  user: Record<string, unknown> | undefined,
  nowMs: number,
  config: TrialEndOfferConfig | null
): TrialEndOffer<K> | null {
  if (!config || trialOfferEligibility(user, nowMs, config.couponId, TRIAL_END_OFFER_INTERVAL[kind]) !== 'eligible') {
    return null;
  }
  const end = trialEnd(user)!;
  return { kind, couponId: config.couponId, percentOff: config.percentOff, ...trialOfferWindow(end), trialEndsAt: end };
}

/** The first-month offer: `trialEndOfferFor('trial_end_monthly', …)`. */
export function trialEndMonthlyOfferFor(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  config: TrialEndOfferConfig | null
): TrialEndMonthlyOffer | null {
  return trialEndOfferFor(TRIAL_END_MONTHLY_OFFER_KIND, user, nowMs, config);
}

/** The first-year offer: `trialEndOfferFor('trial_end_yearly', …)`. */
export function trialEndYearlyOfferFor(
  user: Record<string, unknown> | undefined,
  nowMs: number,
  config: TrialEndOfferConfig | null
): TrialEndYearlyOffer | null {
  return trialEndOfferFor(TRIAL_END_YEARLY_OFFER_KIND, user, nowMs, config);
}

/** A plan's first month with the offer, in `currency` (cents rounded): what the banner and Plan & billing quote. */
export function monthlyOfferPrice(percentOff: number, currency: PlanCurrency, plan: PaidPlan = 'builder'): number {
  return Math.round(planPrice(plan, 'month', currency) * (100 - percentOff)) / 100;
}

/** A plan's first month with the offer, and its list price, in USD (the emails quote Pro). */
export function trialEndOfferPrices(percentOff: number, plan: PaidPlan = 'builder'): { priceUsd: number; fullUsd: number } {
  return { priceUsd: monthlyOfferPrice(percentOff, 'usd', plan), fullUsd: PLANS[plan].monthlyUsd };
}

/** A plan's first year with a `percentOff` yearly offer, and its yearly list price, in USD (the emails and the AI quote Pro). */
export function trialEndYearlyOfferPrices(percentOff: number, plan: PaidPlan = 'builder'): { priceUsd: number; fullUsd: number } {
  const fullUsd = PLANS[plan].yearlyUsd;
  return { priceUsd: Math.round(fullUsd * (100 - percentOff)) / 100, fullUsd };
}
