import { activeBlackFridayOfferEnd } from './entitlements';

/**
 * When the Black Friday banners should count down to, for one reader, or null
 * when they show nothing: outside the window (`blackFridayOffer` in
 * plans.json), or a signed-in reader whose plans summary has no yearly offer
 * (a payer, a comp). A visitor, with no summary, sees it.
 */
export function blackFridayBannerEnd(
  nowMs: number,
  plans: { yearlyOffer?: unknown } | null
): string | null {
  const end = activeBlackFridayOfferEnd(nowMs);
  if (end === null) return null;
  if (plans && !plans.yearlyOffer) return null;
  return new Date(end).toISOString();
}
