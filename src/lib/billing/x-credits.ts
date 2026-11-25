import Stripe from 'stripe';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { retryStripeCall } from '@/lib/stripe-retry';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { PLANS } from './entitlements';
import {
  canBuyXCredits,
  isXCreditKind,
  MAX_PACKS,
  X_CREDIT_FIELD,
  xCreditPack,
  XCreditsUnavailableError,
  type XCreditKind,
} from './x-credits-rules';

export * from './x-credits-rules';

/**
 * Prepaid X credits, sold at cost (Iker, 2026-11-13, #2877).
 *
 * X bills Antwork per post: $0.015 to create one, $0.20 with a link, and
 * $0.005 for the one metrics read each post gets at day 3 (docs.x.com
 * pricing). Credits pass that on with no margin:
 *   - an **X post credit** pays for one X post past the plan's included X
 *     posts ($0.020 each), stored as `xPostCredits` on the user;
 *   - an **X link credit** pays for one X post with a link past the plan's
 *     included link posts ($0.205 each), stored as `xLinkCredits`.
 * Each pack adds a card fee on top (5.2% + €0.25, `PLANS.xCredits.stripeFee`),
 * and no checkout is under $5 (`PLANS.xCredits`).
 *
 * A one-off Stripe Checkout payment priced inline from `plans.json`, so the
 * price has one source and needs no Stripe price object. Credits are spent in
 * the commit's transaction (`commit-post.ts`) and given back when a post that
 * spent them is deleted before it goes out (`delete-post.ts`). They never
 * expire, and credits bought earlier keep their value: a credit is a count,
 * not money (10 link credits for $3 before 2026-11-13).
 */
export const X_CREDITS_FLOW = 'x_link_credits';

const MIN_CHECKOUT_USD = PLANS.xCredits.minCheckoutUsd;

/** The link pack sold before 2026-11-13: a checkout started then and paid later still gets 10 credits a pack. */
const LEGACY_LINK_PACK = 10;

function stripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new XCreditsUnavailableError('not_configured');
  return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2026-11-18.endive' });
}

const PRODUCT_NAME: Record<XCreditKind, string> = {
  post: 'X post credits',
  link: 'X link credits',
};

export async function createXCreditsCheckout(input: {
  userId: string;
  userEmail: string;
  kind: XCreditKind;
  packs: number;
  returnPath?: string;
}): Promise<{ url: string; sessionId: string }> {
  const { kind } = input;
  const doc = await getAdminDb().collection('users').doc(input.userId).get();
  const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
  if (!canBuyXCredits(kind, doc.data(), createdAtMs)) {
    throw new XCreditsUnavailableError(kind === 'link' ? 'plan_has_no_links' : 'plan_has_no_ceiling');
  }

  const pack = xCreditPack(kind);
  const packs = Math.min(MAX_PACKS, Math.max(1, Math.floor(input.packs)));
  // The $5 floor is the pack size's job (every pack is at least $5); this
  // only guards a future pack edited below it.
  if (pack.usd * packs < MIN_CHECKOUT_USD) throw new XCreditsUnavailableError('not_configured');
  const credits = packs * pack.credits;
  const stripe = stripeClient();
  const customer = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
    userId: input.userId,
    userEmail: input.userEmail,
  });
  const returnTo = `${process.env.APP_URL}${input.returnPath ?? '/billing'}`;
  const session = await retryStripeCall(() =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      // Cards only, like the other checkouts: the price is X's cost plus the
      // card fee. Endive refuses `payment_method_types` with a 400.
      allowed_payment_method_types: ['card'],
      customer,
      line_items: [
        {
          quantity: packs,
          price_data: {
            currency: 'usd',
            unit_amount: Math.round(pack.usd * 100),
            product_data: {
              name: `${PRODUCT_NAME[kind]} (${pack.credits})`,
              description:
                kind === 'post'
                  ? `${pack.credits} X posts past your plan's included X posts, at what X charges Antwork plus the card fee.`
                  : `${pack.credits} X posts with a link past your plan's included link posts, at what X charges Antwork plus the card fee.`,
            },
          },
        },
      ],
      success_url: `${returnTo}?success=x_link_credits#x-link-credits`,
      cancel_url: `${returnTo}#x-link-credits`,
      // `credits` is written down here, so a later change of pack size never
      // changes what a checkout already paid for adds.
      metadata: { firebase_uid: input.userId, flow: X_CREDITS_FLOW, kind, packs: String(packs), credits: String(credits) },
      adaptive_pricing: { enabled: true },
      billing_address_collection: 'required',
      automatic_tax: { enabled: true },
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      invoice_creation: { enabled: true },
    })
  );
  if (!session.url) throw new Error('Stripe returned a checkout session without a url');
  await captureServer(input.userId, EVENTS.X_LINK_CREDITS_CHECKOUT_STARTED, { kind, packs, credits });
  return { url: session.url, sessionId: session.id };
}

/** What a paid session adds: its own `credits`, or, for a checkout started before they were written, 10 link credits a pack. */
function sessionCredits(session: Stripe.Checkout.Session): { kind: XCreditKind; packs: number; credits: number } {
  const kind: XCreditKind = isXCreditKind(session.metadata?.kind) ? session.metadata.kind : 'link';
  const packs = Math.min(MAX_PACKS, Math.max(1, Number(session.metadata?.packs) || 1));
  const stated = Number(session.metadata?.credits);
  const credits = Number.isInteger(stated) && stated > 0 ? stated : packs * LEGACY_LINK_PACK;
  return { kind, packs, credits };
}

/**
 * Add the credits a paid checkout bought. Once per session: the purchase is
 * recorded under the user (`x_link_credit_purchases/{sessionId}`) in the same
 * transaction, so a webhook Stripe delivers twice adds them once. Unpaid
 * (an async payment still pending) adds nothing; `async_payment_succeeded`
 * brings it back here paid.
 */
export async function creditXCredits(session: Stripe.Checkout.Session): Promise<number> {
  const uid = session.metadata?.firebase_uid;
  if (!uid || session.metadata?.flow !== X_CREDITS_FLOW || session.payment_status !== 'paid') return 0;
  const { kind, packs, credits } = sessionCredits(session);
  const db = getAdminDb();
  const userRef = db.collection('users').doc(uid);
  const purchaseRef = userRef.collection('x_link_credit_purchases').doc(session.id);
  const added = await db.runTransaction(async (tx) => {
    if ((await tx.get(purchaseRef)).exists) return 0;
    tx.set(purchaseRef, { kind, packs, credits, amountTotal: session.amount_total ?? null, createdAt: new Date() });
    tx.set(userRef, { [X_CREDIT_FIELD[kind]]: FieldValue.increment(credits) }, { merge: true });
    return credits;
  });
  if (added > 0) await captureServer(uid, EVENTS.X_LINK_CREDITS_PURCHASED, { kind, packs, credits });
  return added;
}
