import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { countBillableAccounts } from '@/lib/quota-helpers';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { getAccountPriceId, isAccountPriceConfigured } from '@/lib/usage-price-ids';
import { retryStripeCall } from '@/lib/stripe-retry';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';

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
 * webhook, a double-clicked disconnect, the reconciliation job — converges on
 * the same number. This is the property metered billing does not have, and the
 * reason this is not built on meter events.
 *
 * Returns what it did, so callers can log it without re-reading Stripe.
 */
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

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: '2025-08-27.basil',
  });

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

  await retryStripeCall(() =>
    // The ITEM, never `subscriptions.update` with an `items` array — that form
    // can replace items and orphan the id stored on the user document.
    stripe.subscriptionItems.update(item.id, {
      quantity: desired,
      // Default `create_prorations`: the difference rides the next monthly
      // invoice instead of firing an immediate charge that could fail during an
      // OAuth redirect. Reconciliation passes `none`, because back-charging a
      // customer for OUR drift is wrong.
      proration_behavior: options.proration ?? 'create_prorations',
    })
  );

  log.info('per-account quantity synced', {
    event: 'billing_quantity_synced',
    userId,
    billable,
    from: current,
    to: desired,
  });

  return { changed: true, from: current, to: desired };
}
