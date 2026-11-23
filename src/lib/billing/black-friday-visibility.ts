import { activeBlackFridayOfferEnd, PLANS, type PaidPlan } from './entitlements';
import { money, usd } from './plan-copy-vars';

/** Which offer the Black Friday surfaces show, and when it ends. */
export interface PromoOffer {
  /**
   * `founding` for a reader who holds the founding offer (same coupon, same
   * end): they see it under that name, as on their billing page and in their
   * emails, so nobody is shown two offers for one discount. `black_friday` for
   * everyone else who can take it, visitors included.
   */
  kind: 'black_friday' | 'founding';
  endsAt: string;
}

type PlansWithOffer = { yearlyOffer?: { kind?: string; endsAt?: string } | null } | null;

/**
 * The offer the Black Friday banners show this reader, or null when they show
 * nothing: a founding-offer holder sees theirs whenever it is active; anyone
 * else only inside the window (`blackFridayOffer` in plans.json); and a
 * signed-in reader without a loaded plans summary that holds a yearly offer.
 * A signed-in reader is shown nothing until their summary has loaded, so a
 * payer or a comp never sees the bar, not even for a moment, and neither does
 * one whose summary is missing. A visitor (`signedIn` false) sees Black Friday.
 */
export function promoOffer(nowMs: number, plans: PlansWithOffer, signedIn = false): PromoOffer | null {
  if (signedIn && !plans) return null;
  if (plans && !plans.yearlyOffer) return null;
  // A founding-offer holder sees their own offer for as long as it runs, with
  // or without the Black Friday window (Iker, 2026-11-19), counting down to
  // its own end.
  if (plans?.yearlyOffer?.kind === 'founding') {
    const own = plans.yearlyOffer.endsAt ? Date.parse(plans.yearlyOffer.endsAt) : Number.NaN;
    if (Number.isFinite(own) && own > nowMs) return { kind: 'founding', endsAt: new Date(own).toISOString() };
    return null;
  }
  const end = activeBlackFridayOfferEnd(nowMs);
  if (end === null) return null;
  return { kind: 'black_friday', endsAt: new Date(end).toISOString() };
}

/** When the Black Friday banners should count down to, for one reader, or null. */
export function blackFridayBannerEnd(nowMs: number, plans: PlansWithOffer, signedIn = false): string | null {
  return promoOffer(nowMs, plans, signedIn)?.endsAt ?? null;
}

/**
 * The offer said in money rather than percentages, so the 50% never reads as
 * stacking on yearly's own discount: what a plan's first year costs with it,
 * and what the plan costs every year after. From plans.json; Pro by default.
 */
export function offerFigures(
  percentOff: number,
  locale: string,
  plan: PaidPlan = 'builder'
): { first: string; yearly: string } {
  const yearly = PLANS[plan].yearlyUsd;
  return { first: money(usd((yearly * (100 - percentOff)) / 100), locale), yearly: money(usd(yearly), locale) };
}
