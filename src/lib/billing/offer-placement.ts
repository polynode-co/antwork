/**
 * Where a trial-end offer (the first month off, `trial-end-offer.ts`, and the
 * review bonus, `review-bonus.ts`) was shown or clicked: the `placement` on
 * `trial_offer_shown` / `review_offer_shown` and on `trial_offer_clicked` /
 * `review_offer_clicked`, so each channel's conversion can be told apart.
 *
 *   email   the trial ending or ended email
 *   mcp     a tool result an AI relayed (`trialNotice.offers`)
 *   api     the REST API's `GET /api/v1/usage` (`trialNotice.offers`)
 *   banner  the in-app trial countdown banner
 *   card    the in-app review bonus card
 *
 * A link sent outside the app (an email's, a tool result's) carries its
 * placement as `?placement=`, so the click keeps it. No server imports: the
 * checkout starter and the testimonial page read it in the browser.
 */
export type OfferPlacement = 'email' | 'mcp' | 'api' | 'banner' | 'card';

/** The query parameter a link from outside the app carries its placement in. */
export const OFFER_PLACEMENT_PARAM = 'placement';

/** The placements a link can carry: only the channels outside the app. */
export type LinkPlacement = Extract<OfferPlacement, 'email' | 'mcp' | 'api'>;

/** A link's `?placement=` value, or `null` when it carries none we know. */
export function linkPlacement(value: unknown): LinkPlacement | null {
  return value === 'email' || value === 'mcp' || value === 'api' ? value : null;
}
