/**
 * What `/pricing?start=<plan>` does for a signed-in reader. Pure, so the
 * rules are tested without the page (`ProCheckoutStarter` acts on the answer).
 *
 *   new_trial  a sign-up that just came back from the sign-in this link sent
 *              them to: the chosen plan's trial starts and they go to
 *              onboarding. Never checkout: no one pays before seeing the app.
 *   trial      a "start trial" button with the account's one trial still open.
 *   billing    a payer (the switch is confirmed inside the card), or a link
 *              that never chose a period.
 *   checkout   everyone else: Stripe Checkout is the confirm step.
 */
export type PricingStartStep = 'new_trial' | 'trial' | 'billing' | 'checkout';

/** Added to the return URL when a plan link sends a signed-out visitor to sign in. */
export const PRICING_START_SIGNED_IN_PARAM = 'signedin';

export function pricingStartStep(reader: {
  /** The link sent them to sign in and this is the return from it. */
  cameFromSignIn: boolean;
  /** That sign-in created the account (`isNewlyCreatedAuthUser`). */
  newAccount: boolean;
  wantsTrial: boolean;
  canTrial: boolean;
  paying: boolean;
  interval: string | null;
}): PricingStartStep {
  // Both, because a new account stays "new" for its whole first session: a
  // signed-in first-day reader pressing "Keep Pro" is buying, not signing up.
  if (reader.cameFromSignIn && reader.newAccount && !reader.paying) return 'new_trial';
  if (reader.wantsTrial && reader.canTrial) return 'trial';
  if (reader.paying || (reader.interval !== 'month' && reader.interval !== 'year')) return 'billing';
  return 'checkout';
}
