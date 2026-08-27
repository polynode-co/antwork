import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { countBillableAccounts } from '@/lib/quota-helpers';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { getAccountPriceId, isAccountPriceConfigured } from '@/lib/usage-price-ids';
import { retryStripeCall } from '@/lib/stripe-retry';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { StripeCustomerService } from '@/services/stripe-customer-service';

/**
 * Marks a Checkout session as belonging to per-account billing, so the webhook
 * can tell it apart from a legacy plan upgrade.
 */
export const ACCOUNT_BILLING_FLOW = 'account_billing';

/**
 * Keep the Stripe subscription quantity equal to the user's billable accounts.
 *
 * Per-account pricing is a seat model, not consumption: one licensed price whose
 * `quantity` is `max(0, billableAccounts - FREE_ACCOUNT_ALLOWANCE)`. Stripe
 * prorates the mid-cycle difference in both directions, so connecting on the
 * 10th costs two thirds of a month and disconnecting credits the remainder,
 * with no user interaction. That is what makes the payment frictionless once a
 * card is on file.
 *
 * IDEMPOTENT BY CONSTRUCTION. `subscriptionItems.update({ quantity })` sets an
 * absolute value rather than appending, so calling this twice — a retried
 * webhook, a double-clicked disconnect, `cron/billing-reconcile` — converges on
 * the same number. This is the property metered billing does not have, and the
 * reason this is not built on meter events.
 *
 * Returns what it did, so callers can log it without re-reading Stripe.
 */
/**
 * Subscription statuses that mean "this user has a usable card on file".
 *
 * `past_due` counts DELIBERATELY. The payment method is still attached and the
 * mandate is still live, so a further account belongs on the existing
 * subscription. Answering a failed payment by selling the user a second
 * subscription is the worst available response: it doubles the bill, splits the
 * dunning, and leaves two objects where `cron/billing-reconcile` expects one.
 */
const LIVE_SUBSCRIPTION_STATUSES = new Set<Stripe.Subscription.Status>([
  'active',
  'trialing',
  'past_due',
]);

function stripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('Stripe is not configured');
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-08-27.basil' });
}

/**
 * The user's per-account subscription, if one exists and can still be billed.
 *
 * THIS IS THE FUNCTION THAT DECIDES CARD-VERSUS-NO-CARD, and it is the fix for
 * a real defect: without it, every connection past the allowance opened a fresh
 * Checkout, and a user who connected a 3rd account and then a 4th ended up with
 * TWO subscriptions on one customer — one at quantity 1 and another at
 * quantity 2, billing $15/mo for four accounts instead of $10.
 *
 * The error handling is asymmetric on purpose:
 *
 *  - `resource_missing` returns null. The stored id points at nothing, so there
 *    is genuinely no subscription and Checkout is the right answer.
 *  - ANY OTHER Stripe failure THROWS. Returning null on a timeout would route
 *    the user into Checkout and mint the duplicate subscription this function
 *    exists to prevent. A refused connection is recoverable; a second
 *    subscription bills silently every month until someone notices.
 */
export async function getLiveAccountSubscription(
  userId: string
): Promise<Stripe.Subscription | null> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const subscriptionId = userDoc.data()?.accountSubscriptionId as string | undefined;
  if (!subscriptionId) return null;

  let subscription: Stripe.Subscription;
  try {
    subscription = await retryStripeCall(() => stripeClient().subscriptions.retrieve(subscriptionId));
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.code === 'resource_missing'
    ) {
      return null;
    }
    throw error;
  }

  return LIVE_SUBSCRIPTION_STATUSES.has(subscription.status) ? subscription : null;
}

/**
 * 00:00 UTC on the 1st of next month — when the first invoice falls due.
 *
 * Used as the Checkout `billing_cycle_anchor` so the card-capture step charges
 * NOTHING today (verified against the live test-mode API: `amount_total` comes
 * back 0 while the card is still collected and the merchant-initiated mandate
 * still set up). The user connects an account and sees a card form with no
 * amount attached to it, which is the frictionless property this pricing model
 * was built for.
 *
 * Always less than one month out, which Stripe requires of an anchor set at
 * creation, and it lands every customer on a common billing date.
 */
export function firstOfNextMonthUtc(now = new Date()): number {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return Math.floor(Date.UTC(year + (month === 11 ? 1 : 0), (month + 1) % 12, 1) / 1000);
}

export type QuantitySyncResult =
  | { changed: false; reason: 'no_subscription' | 'not_configured' | 'already_correct'; quantity?: number }
  | { changed: true; from: number; to: number };

export async function syncAccountQuantity(
  userId: string,
  options: { proration?: 'create_prorations' | 'none' } = {}
): Promise<QuantitySyncResult> {
  if (!isAccountPriceConfigured()) {
    return { changed: false, reason: 'not_configured' };
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    return { changed: false, reason: 'not_configured' };
  }

  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const subscriptionId = userDoc.data()?.accountSubscriptionId as string | undefined;

  // No usage subscription yet: the user is inside the free allowance, or has
  // not been through checkout. Nothing to sync, and creating one here would
  // charge someone who never saw a price.
  if (!subscriptionId) {
    return { changed: false, reason: 'no_subscription' };
  }

  const stripe = stripeClient();

  const billable = await countBillableAccounts(userId);
  const desired = Math.max(0, billable - FREE_ACCOUNT_ALLOWANCE);

  const subscription = await retryStripeCall(() => stripe.subscriptions.retrieve(subscriptionId));
  const priceId = getAccountPriceId();
  const item = subscription.items.data.find((i) => i.price?.id === priceId);

  if (!item) {
    // The subscription exists but carries no per-account item. Reported rather
    // than repaired: silently adding a priced item to someone's subscription is
    // not a thing this function should decide to do.
    await reportServerError(
      new Error('Usage subscription has no per-account item'),
      'billing.account_item_missing',
      { distinctId: userId }
    );
    return { changed: false, reason: 'no_subscription' };
  }

  const current = item.quantity ?? 0;
  if (current === desired) {
    return { changed: false, reason: 'already_correct', quantity: desired };
  }

  // Before the first invoice, nothing is billed at all: checkout sets
  // `billing_cycle_anchor` to the 1st of next month with no proration, so the
  // remainder of the current month is free. Prorating a change made INSIDE that
  // window would charge for a period the user's other accounts got for nothing
  // — connect a 3rd account on the 27th and pay zero until the 1st, connect a
  // 4th on the 29th and pay ~$0.32 for the same three days. One window, one
  // rule.
  //
  // The anchor is a fixed reference, not a moving period boundary, so it stops
  // being in the future the moment the first invoice is cut. The subscription
  // is already in hand from the retrieve above, so this costs no extra call.
  const preFirstInvoice = (subscription.billing_cycle_anchor ?? 0) * 1000 > Date.now();
  const proration =
    options.proration ?? (preFirstInvoice ? 'none' : 'create_prorations');

  await retryStripeCall(() =>
    // The ITEM, never `subscriptions.update` with an `items` array — that form
    // can replace items and orphan the id stored on the user document.
    stripe.subscriptionItems.update(item.id, {
      quantity: desired,
      // `create_prorations` writes proration LINE ITEMS; it does not invoice.
      // The difference rides the next monthly invoice instead of firing an
      // immediate charge that could fail mid-OAuth-redirect — `always_invoice`
      // is the option that would charge now, and it is not wanted here.
      // Reconciliation passes `none` explicitly, because back-charging a
      // customer for OUR drift is wrong.
      proration_behavior: proration,
    })
  );

  log.info('per-account quantity synced', {
    event: 'billing_quantity_synced',
    userId,
    billable,
    from: current,
    to: desired,
    proration,
  });

  return { changed: true, from: current, to: desired };
}

/**
 * Raised when a checkout would create a second per-account subscription.
 *
 * Distinct from a generic failure because the correct response is not to retry
 * the checkout — it is to sync the quantity on the subscription that already
 * exists.
 */
export class DuplicateAccountSubscriptionError extends Error {
  readonly userId: string;

  constructor(userId: string) {
    super('This user already has a per-account subscription; sync its quantity instead.');
    this.name = 'DuplicateAccountSubscriptionError';
    this.userId = userId;
  }
}

/**
 * Start the checkout that turns pending accounts into billable ones.
 *
 * Reuses the session shape proven by `create-checkout-session/route.ts` —
 * automatic tax, tax-id collection, billing address, and `firebase_uid` in BOTH
 * `metadata` and `subscription_data.metadata`, because every webhook handler
 * resolves the user from `customer.metadata.firebase_uid` and silently no-ops
 * without it.
 *
 * `mode: 'subscription'` is what makes later charges frictionless: Checkout
 * attaches the payment method as the subscription default with a
 * merchant-initiated mandate, so every subsequent invoice is off-session and
 * SCA-exempt. That is why this is not a SetupIntent plus manual off-session
 * PaymentIntents.
 *
 * This is the first and only place a non-paying user gets a Stripe customer.
 * That is deliberate: signup and the free allowance must create no Stripe
 * object at all.
 */
export async function createAccountCheckoutSession(input: {
  userId: string;
  userEmail: string;
  pendingAccountIds: string[];
  workspaceId: string;
  returnPath?: string;
}): Promise<{ url: string; sessionId: string }> {
  const stripe = stripeClient();

  // THE MONEY GUARD. Callers are expected to check `getLiveAccountSubscription`
  // and sync the quantity instead of coming here, but a missed call site used
  // to mean a SECOND subscription on the same customer, billing forever
  // alongside the first. This refuses rather than trusting eleven OAuth
  // callbacks to have got it right.
  if (await getLiveAccountSubscription(input.userId)) {
    throw new DuplicateAccountSubscriptionError(input.userId);
  }

  const customer = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
    userId: input.userId,
    userEmail: input.userEmail,
  });

  const billable = await countBillableAccounts(input.userId);
  // The pending accounts are not billable yet, so they are not in that count.
  const quantity = Math.max(
    1,
    billable + input.pendingAccountIds.length - FREE_ACCOUNT_ALLOWANCE
  );

  const returnTo =
    input.returnPath ?? `/workspace/${input.workspaceId}/connections`;

  const session = await retryStripeCall(() =>
    stripe.checkout.sessions.create({
      mode: 'subscription',
      payment_method_types: ['card'],
      customer,
      line_items: [
        {
          price: getAccountPriceId(),
          quantity,
          adjustable_quantity: { enabled: false },
        },
      ],
      success_url: `${process.env.APP_URL}${returnTo}?success=account_billing_started`,
      cancel_url: `${process.env.APP_URL}${returnTo}?error=account_billing_cancelled`,
      metadata: {
        firebase_uid: input.userId,
        flow: ACCOUNT_BILLING_FLOW,
        pending_account_ids: input.pendingAccountIds.join(','),
      },
      subscription_data: {
        // Nothing is charged at card capture. The anchor pushes the first
        // invoice to the 1st of next month and `none` suppresses the
        // part-month proration that would otherwise be due immediately, so
        // Checkout renders a $0 total and still collects the card.
        billing_cycle_anchor: firstOfNextMonthUtc(),
        proration_behavior: 'none',
        metadata: {
          firebase_uid: input.userId,
          flow: ACCOUNT_BILLING_FLOW,
        },
      },
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      automatic_tax: { enabled: true },
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      payment_method_collection: 'always',
    })
  );

  if (!session.url) {
    throw new Error('Stripe returned a checkout session without a url');
  }
  return { url: session.url, sessionId: session.id };
}
