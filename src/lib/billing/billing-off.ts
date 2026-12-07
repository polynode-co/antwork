/**
 * The no-billing switch, for a self-hosted deployment without Stripe.
 *
 * `ANTWORK_BILLING_OFF=true` makes every user the unlimited comp
 * (`resolvePlanEntitlements`): no plan limits, no trial, no offers, nothing to
 * buy. No Stripe client is ever built (`stripeSecretKey` answers nothing, even
 * with a key set), `/api/stripe/*` and the Stripe-backed `/api/billing/*`
 * routes answer 404 (`billingOffNotFound`), the billing crons do nothing, and
 * the app shell hides Plan & billing and Invoices (`billingOff` in
 * `/api/user/subscription`).
 *
 * Off unless set, so a deployment that does not set it behaves exactly as
 * before. A plain server variable read at request time: no rebuild needed.
 * Pure (no `next/server`), because `entitlements.ts` reads it and the browser
 * imports that module's constants; in the browser it is always false, so
 * nothing there may decide on it except through the server's answer.
 */

type Env = Record<string, string | undefined>;

function serverEnv(): Env {
  return typeof process !== 'undefined' && process.env ? process.env : {};
}

export function isBillingOff(env: Env = serverEnv()): boolean {
  return /^(1|true|yes)$/i.test((env.ANTWORK_BILLING_OFF ?? '').trim());
}

/**
 * The Stripe secret key, or undefined when billing is off or none is set.
 * Every Stripe client in `src/` is built from this, never from
 * `process.env.STRIPE_SECRET_KEY` directly (`billing-off.test.ts`), so the
 * switch cannot be bypassed by a key left in the environment.
 */
export function stripeSecretKey(env: Env = serverEnv()): string | undefined {
  if (isBillingOff(env)) return undefined;
  return env.STRIPE_SECRET_KEY || undefined;
}
