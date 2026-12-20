import Stripe from 'stripe';
import { stripeSecretKey } from './billing-off';
import { activeYearlyOffer, type YearlyOffer } from './entitlements';
import {
  TRIAL_END_MONTHLY_OFFER_KIND,
  TRIAL_END_OFFER_INTERVAL,
  TRIAL_END_YEARLY_OFFER_KIND,
  trialEndCouponIdFor,
  trialEndOfferFor,
  trialOfferCouponId,
  trialOfferEligibility,
  type TrialEndMonthlyOffer,
  type TrialEndOffer,
  type TrialEndOfferConfig,
  type TrialEndOfferKind,
  type TrialEndYearlyOffer,
} from './trial-end-offer';

/** How long a coupon's terms are kept between reads: one Stripe call per coupon per instance per ten minutes. */
const COUPON_CACHE_MS = 10 * 60_000;

const cached = new Map<string, { at: number; config: TrialEndOfferConfig | null }>();

/** Forget the cached coupons (tests). */
export function resetTrialOfferCouponCache(): void {
  cached.clear();
}

/**
 * A trial-end coupon's id and percentage, read from Stripe: `null` when it is
 * missing, no longer redeemable, or not a percentage off. Not knowing means
 * no offer, so a Stripe failure leaves the page and the checkout at list price.
 */
export async function trialOfferCoupon(
  couponId: string | null = trialOfferCouponId(),
  nowMs: number = Date.now()
): Promise<TrialEndOfferConfig | null> {
  if (!couponId) return null;
  const hit = cached.get(couponId);
  if (hit && nowMs - hit.at < COUPON_CACHE_MS) return hit.config;
  const secretKey = stripeSecretKey();
  if (!secretKey) return null;
  let config: TrialEndOfferConfig | null = null;
  try {
    const coupon = await new Stripe(secretKey, { apiVersion: '2026-11-18.endive' }).coupons.retrieve(couponId);
    const percentOff = coupon.percent_off ?? 0;
    config = coupon.valid && percentOff > 0 && percentOff < 100 ? { couponId: coupon.id, percentOff } : null;
    if (!config) console.warn('[billing] a trial-end coupon is not a redeemable percentage off; no offer:', couponId);
  } catch (error) {
    // error-reporting: log-only — no coupon answer means no offer; the next read asks again.
    console.warn('[billing] trial-end coupon unavailable:', couponId, error);
    return null;
  }
  cached.set(couponId, { at: nowMs, config });
  return config;
}

/**
 * The trial-end offer of `kind` this person gets now (`trialEndOfferFor`),
 * asking Stripe for the coupon only once the user document alone says they
 * are inside a window.
 */
export async function resolveTrialEndOffer<K extends TrialEndOfferKind>(
  kind: K,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<TrialEndOffer<K> | null> {
  const couponId = trialEndCouponIdFor(kind);
  if (trialOfferEligibility(user, nowMs, couponId, TRIAL_END_OFFER_INTERVAL[kind]) !== 'eligible') return null;
  return trialEndOfferFor(kind, user, nowMs, await trialOfferCoupon(couponId, nowMs));
}

/** The first month off a monthly plan, now. */
export function resolveTrialEndMonthlyOffer(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<TrialEndMonthlyOffer | null> {
  return resolveTrialEndOffer(TRIAL_END_MONTHLY_OFFER_KIND, user, nowMs);
}

/** The first year off a yearly plan, now. */
export function resolveTrialEndYearlyOffer(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<TrialEndYearlyOffer | null> {
  return resolveTrialEndOffer(TRIAL_END_YEARLY_OFFER_KIND, user, nowMs);
}

/** Both trial-end offers this person gets now. */
export async function resolveTrialEndOffers(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<{ monthly: TrialEndMonthlyOffer | null; yearly: TrialEndYearlyOffer | null }> {
  const [monthly, yearly] = await Promise.all([
    resolveTrialEndMonthlyOffer(user, nowMs),
    resolveTrialEndYearlyOffer(user, nowMs),
  ]);
  return { monthly, yearly };
}

/** The trial-end yearly offer as the plan pages and a yearly checkout hold any yearly offer. */
export function asYearlyOffer(offer: TrialEndYearlyOffer): YearlyOffer {
  return { kind: 'trial_end', couponId: offer.couponId, percentOff: offer.percentOff, endsAt: offer.endsAt };
}

/**
 * The offer a yearly checkout takes for this person now: any founding, Black
 * Friday or launch offer first (`activeYearlyOffer`), else the trial-end
 * first year off. What the plan pages, the banner and the emails quote for
 * the yearly path.
 */
export async function yearlyOfferNow(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<YearlyOffer | null> {
  const own = activeYearlyOffer(user, nowMs);
  if (own) return own;
  const trialEnd = await resolveTrialEndYearlyOffer(user, nowMs);
  return trialEnd ? asYearlyOffer(trialEnd) : null;
}
