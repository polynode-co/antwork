import { PLANS, activePersonalOffer, activeYearlyOffer, isComped, millis, trialEnd, type PaidPlan } from './entitlements';
import { planPrice, type PlanCurrency } from './currency';

/**
 * The trial-end monthly offer: a discount on the first month of a monthly
 * Pro or Business plan, for someone whose no-card trial has just ended,
 * during `windowDays` from that end. Once per person: the trial happens once,
 * and anyone who has ever had a paid subscription is out.
 *
 * Like the launch offer, its terms live in the environment, not in the
 * repository: `TRIAL_END_MONTHLY_OFFER` holds
 *
 *   {"couponId": "<Stripe coupon id, duration once>", "percentOff": <1-100>,
 *    "windowDays": <days, default 7>, "endsAt": "<ISO time>"}
 *
 * Unset, empty, malformed or without a coupon id, there is no offer and
 * nothing changes. `endsAt` closes it for everyone: a window still running
 * then is cut short. The coupon is created in Stripe separately.
 *
 * Shown and applied only with the PostHog flag `trial-end-monthly-offer` on
 * for the person (`trial-end-offer-server.ts`), and never next to another
 * offer: the founding, Black Friday or launch offer, or a personal one, wins.
 */
export const TRIAL_END_MONTHLY_OFFER_FLAG = 'trial-end-monthly-offer';

/** What `pro_checkout_started` and `pro_subscribed` say (`offer`) when the coupon went on. */
export const TRIAL_END_MONTHLY_OFFER_KIND = 'trial_end_monthly';

/** The plans the offer discounts, monthly only. */
export const TRIAL_END_OFFER_PLANS: readonly PaidPlan[] = ['builder', 'business'];

const DAY = 86_400_000;
const DEFAULT_WINDOW_DAYS = 7;

export interface TrialEndMonthlyOfferConfig {
  couponId: string;
  percentOff: number;
  windowDays: number;
  /** Epoch ms. */
  endsAt: number;
}

let warnedFor: string | null = null;

/** The offer `raw` describes (default `process.env.TRIAL_END_MONTHLY_OFFER`), or `null`. */
export function trialEndMonthlyOfferConfig(
  raw: string | undefined = process.env.TRIAL_END_MONTHLY_OFFER
): TrialEndMonthlyOfferConfig | null {
  if (!raw || !raw.trim()) return null;
  let value: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    value = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    // error-reporting: log-only — a malformed setting means no offer; warned once below.
    value = null;
  }
  const couponId = typeof value?.couponId === 'string' ? value.couponId.trim() : '';
  const percentOff = typeof value?.percentOff === 'number' ? value.percentOff : NaN;
  const windowDays = value?.windowDays === undefined ? DEFAULT_WINDOW_DAYS : value.windowDays;
  const endsAt = typeof value?.endsAt === 'string' ? Date.parse(value.endsAt) : NaN;
  if (
    !couponId ||
    !(percentOff > 0 && percentOff < 100) ||
    typeof windowDays !== 'number' ||
    !(windowDays > 0) ||
    !Number.isFinite(endsAt)
  ) {
    if (warnedFor !== raw) {
      warnedFor = raw;
      console.warn('[billing] TRIAL_END_MONTHLY_OFFER is set but not a valid offer; there is no trial-end offer');
    }
    return null;
  }
  return { couponId, percentOff, windowDays, endsAt };
}

/** The offer one person gets: its coupon, percentage and window. */
export interface TrialEndMonthlyOffer {
  kind: typeof TRIAL_END_MONTHLY_OFFER_KIND;
  couponId: string;
  percentOff: number;
  /** Epoch ms: the trial's end. */
  startsAt: number;
  /** Epoch ms: `windowDays` later, or the offer's own end if sooner. */
  endsAt: number;
}

/**
 * Ever had a paid subscription (live, cancelled or ended): the offer is for
 * a first payment only. `proSubscriptionId` stays on the user after the plan
 * ends; `proPlanEndedAt` marks a plan that did.
 */
export function hasEverPaid(user: Record<string, unknown> | undefined): boolean {
  return (typeof user?.proSubscriptionId === 'string' && user.proSubscriptionId !== '') || millis(user?.proPlanEndedAt) !== null;
}

/**
 * This person's window, before the flag is asked: from the trial's end for
 * `windowDays`, cut at the offer's `endsAt`. `null` for someone who has paid,
 * is comped, never had a trial, or holds another offer now (founding, Black
 * Friday, launch, or a personal monthly one).
 *
 * `upcoming` also answers for a trial still running, whose window opens at
 * its end (the "your trial ends soon" email announces it); without it the
 * window must be open at `nowMs`, as for a checkout or a banner.
 */
export function trialEndMonthlyOfferFor(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  opts: { upcoming?: boolean; config?: TrialEndMonthlyOfferConfig | null } = {}
): TrialEndMonthlyOffer | null {
  const config = opts.config === undefined ? trialEndMonthlyOfferConfig() : opts.config;
  if (!config || !user) return null;
  if (hasEverPaid(user) || isComped(user)) return null;
  const startsAt = trialEnd(user);
  if (startsAt === null) return null;
  const endsAt = Math.min(startsAt + config.windowDays * DAY, config.endsAt);
  if (startsAt >= endsAt) return null;
  const open = nowMs >= startsAt && nowMs < endsAt;
  const ahead = opts.upcoming === true && nowMs < startsAt;
  if (!open && !ahead) return null;
  // Another offer wins: the yearly ones, or a discount granted by hand.
  if (activeYearlyOffer(user, nowMs) !== null || activePersonalOffer(user, 'month', nowMs) !== null) return null;
  return { kind: TRIAL_END_MONTHLY_OFFER_KIND, couponId: config.couponId, percentOff: config.percentOff, startsAt, endsAt };
}

/** A plan's first month with the offer, in `currency` (cents rounded): what the banner and Plan & billing quote. */
export function monthlyOfferPrice(percentOff: number, currency: PlanCurrency, plan: PaidPlan = 'builder'): number {
  return Math.round(planPrice(plan, 'month', currency) * (100 - percentOff)) / 100;
}

/** A plan's first month with the offer, and its list price, in USD (the emails quote Pro). */
export function trialEndOfferPrices(percentOff: number, plan: PaidPlan = 'builder'): { priceUsd: number; fullUsd: number } {
  return { priceUsd: monthlyOfferPrice(percentOff, 'usd', plan), fullUsd: PLANS[plan].monthlyUsd };
}

/** On for `true` (a boolean rollout) or `test` (an experiment's variant), like `trial-price-copy`. */
export function trialEndOfferFlagOn(value: string | boolean | undefined | null): boolean {
  return value === true || value === 'test';
}
