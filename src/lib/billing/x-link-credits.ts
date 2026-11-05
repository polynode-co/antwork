import Stripe from 'stripe';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { retryStripeCall } from '@/lib/stripe-retry';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { PLANS, resolvePlanEntitlements } from './entitlements';
import { getXLinkCreditsPriceId } from './plans-price-ids';

/**
 * Prepaid X link credits: one X post with a link each, past the link posts the
 * plan includes per billing cycle (`x-allowance.ts`). X charges Antwork $0.20
 * for a post with a link against $0.015 without, so a pack is priced at about
 * X's own price (`PLANS.xLinkCredits`).
 *
 * A one-off Stripe Checkout payment, no metering: credits are stored on the
 * user (`xLinkCredits`), spent in the commit's transaction and refunded when a
 * post that spent one is deleted before it goes out. They never expire.
 */
export const X_LINK_CREDITS_FLOW = 'x_link_credits';

/** Most packs in one checkout. */
export const MAX_PACKS = 10;

export class XLinkCreditsUnavailableError extends Error {
  constructor(readonly reason: 'not_configured' | 'plan_has_no_links') {
    super(`X link credits unavailable: ${reason}`);
    this.name = 'XLinkCreditsUnavailableError';
  }
}

function stripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured');
  return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2026-08-26.dahlia' });
}

/** Whether this owner may buy credits: the price exists here, and their plan allows links. */
export function canBuyXLinkCredits(user: Record<string, unknown> | undefined, createdAtMs: number | null): boolean {
  return getXLinkCreditsPriceId() !== null && resolvePlanEntitlements(user, Date.now(), createdAtMs).x.linkPostsPerMonth !== 0;
}

export async function createXLinkCreditsCheckout(input: {
  userId: string;
  userEmail: string;
  packs: number;
  returnPath?: string;
}): Promise<{ url: string; sessionId: string }> {
  const price = getXLinkCreditsPriceId();
  if (!price) throw new XLinkCreditsUnavailableError('not_configured');
  const doc = await getAdminDb().collection('users').doc(input.userId).get();
  const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
  // Free has no links on X (`x_link_requires_paid`): credits would buy nothing.
  if (!canBuyXLinkCredits(doc.data(), createdAtMs)) throw new XLinkCreditsUnavailableError('plan_has_no_links');

  const packs = Math.min(MAX_PACKS, Math.max(1, Math.floor(input.packs)));
  const stripe = stripeClient();
  const customer = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
    userId: input.userId,
    userEmail: input.userEmail,
  });
  const returnTo = `${process.env.APP_URL}${input.returnPath ?? '/billing'}`;
  const session = await retryStripeCall(() =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      customer,
      line_items: [{ price, quantity: packs }],
      success_url: `${returnTo}?success=x_link_credits#x-link-credits`,
      cancel_url: `${returnTo}#x-link-credits`,
      metadata: { firebase_uid: input.userId, flow: X_LINK_CREDITS_FLOW, packs: String(packs) },
      adaptive_pricing: { enabled: true },
      billing_address_collection: 'required',
      automatic_tax: { enabled: true },
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      invoice_creation: { enabled: true },
    })
  );
  if (!session.url) throw new Error('Stripe returned a checkout session without a url');
  await captureServer(input.userId, EVENTS.X_LINK_CREDITS_CHECKOUT_STARTED, { packs });
  return { url: session.url, sessionId: session.id };
}

/**
 * Add the credits a paid checkout bought. Once per session: the purchase is
 * recorded under the user (`x_link_credit_purchases/{sessionId}`) in the same
 * transaction, so a webhook Stripe delivers twice adds them once. Unpaid
 * (an async payment still pending) adds nothing; `async_payment_succeeded`
 * brings it back here paid.
 */
export async function creditXLinkCredits(session: Stripe.Checkout.Session): Promise<number> {
  const uid = session.metadata?.firebase_uid;
  if (!uid || session.metadata?.flow !== X_LINK_CREDITS_FLOW || session.payment_status !== 'paid') return 0;
  const packs = Math.min(MAX_PACKS, Math.max(1, Number(session.metadata?.packs) || 1));
  const credits = packs * PLANS.xLinkCredits.pack;
  const db = getAdminDb();
  const userRef = db.collection('users').doc(uid);
  const purchaseRef = userRef.collection('x_link_credit_purchases').doc(session.id);
  const added = await db.runTransaction(async (tx) => {
    if ((await tx.get(purchaseRef)).exists) return 0;
    tx.set(purchaseRef, { packs, credits, amountTotal: session.amount_total ?? null, createdAt: new Date() });
    tx.set(userRef, { xLinkCredits: FieldValue.increment(credits) }, { merge: true });
    return credits;
  });
  if (added > 0) await captureServer(uid, EVENTS.X_LINK_CREDITS_PURCHASED, { packs, credits });
  return added;
}
