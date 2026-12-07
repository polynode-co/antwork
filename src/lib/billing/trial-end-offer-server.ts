import Stripe from 'stripe';
import { stripeSecretKey } from './billing-off';
import { hasPublishedPost } from './review-bonus-server';
import {
  trialEndMonthlyOfferFor,
  trialOfferCouponId,
  trialOfferEligibility,
  type TrialEndMonthlyOffer,
  type TrialEndMonthlyOfferConfig,
} from './trial-end-offer';

/** How long the coupon's terms are kept between reads: one Stripe call per instance per ten minutes. */
const COUPON_CACHE_MS = 10 * 60_000;

let cached: { couponId: string; at: number; config: TrialEndMonthlyOfferConfig | null } | null = null;

/** Forget the cached coupon (tests). */
export function resetTrialOfferCouponCache(): void {
  cached = null;
}

/**
 * The coupon's id and percentage, read from Stripe: `null` when it is
 * missing, no longer redeemable, or not a percentage off. Not knowing means
 * no offer, so a Stripe failure leaves the page and the checkout at list price.
 */
export async function trialOfferCoupon(
  couponId: string | null = trialOfferCouponId(),
  nowMs: number = Date.now()
): Promise<TrialEndMonthlyOfferConfig | null> {
  if (!couponId) return null;
  if (cached && cached.couponId === couponId && nowMs - cached.at < COUPON_CACHE_MS) return cached.config;
  const secretKey = stripeSecretKey();
  if (!secretKey) return null;
  let config: TrialEndMonthlyOfferConfig | null = null;
  try {
    const coupon = await new Stripe(secretKey, { apiVersion: '2026-11-18.endive' }).coupons.retrieve(couponId);
    const percentOff = coupon.percent_off ?? 0;
    config = coupon.valid && percentOff > 0 && percentOff < 100 ? { couponId: coupon.id, percentOff } : null;
    if (!config) console.warn('[billing] the trial first-month coupon is not a redeemable percentage off; no offer');
  } catch (error) {
    // error-reporting: log-only — no coupon answer means no offer; the next read asks again.
    console.warn('[billing] trial first-month coupon unavailable:', error);
    return null;
  }
  cached = { couponId, at: nowMs, config };
  return config;
}

/**
 * The trial's first-month offer this person gets now
 * (`trialEndMonthlyOfferFor`), asking for the published-post count and the
 * coupon only once the user document alone says they are inside a window.
 */
export async function resolveTrialEndMonthlyOffer(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<TrialEndMonthlyOffer | null> {
  const couponId = trialOfferCouponId();
  if (trialOfferEligibility(user, nowMs, true, couponId) !== 'eligible') return null;
  const [published, config] = await Promise.all([hasPublishedPost(userId), trialOfferCoupon(couponId, nowMs)]);
  return trialEndMonthlyOfferFor(user, nowMs, config, published);
}
