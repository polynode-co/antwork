import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { countBillableAccounts, countPendingAccounts } from '@/lib/quota-helpers';
import { billableQuantity } from '@/lib/billing/account-allowance';
import { getAccountAllowance } from '@/lib/billing/account-allowance-server';
import { getAccountPriceId, isAccountPriceConfigured } from '@/lib/usage-price-ids';
import { retryStripeCall } from '@/lib/stripe-retry';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import {
  captureAccountCheckoutStarted,
  type AccountCheckoutTrigger,
} from '@/lib/billing-analytics';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { stripeSecretKey } from './billing-off';

/**
 * Marks a Checkout session as belonging to per-account billing, so the webhook
 * can tell it apart from a legacy plan upgrade.
 */
export const ACCOUNT_BILLING_FLOW = 'account_billing';

/**
 * Keep the Stripe subscription quantity equal to the user's billable accounts.
 *
 * Per-account pricing is a seat model, not consumption: one licensed price whose
 * `quantity` is `max(0, billableAccounts - allowance)`, the allowance coming
 * from the user rather than the module constant so a comp reaches Stripe. Stripe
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
  const secretKey = stripeSecretKey();
  if (!secretKey) {
    throw new Error('Stripe is not configured');
  }
  return new Stripe(secretKey, { apiVersion: '2026-11-18.endive' });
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
 * `billable` rides on every variant so callers do not recount.
 *
 * Disconnect and the activation emitters both need the seat count immediately
 * after the write, and this function has just read it. A second
 * `countBillableAccounts` would be two more Firestore queries for a number that
 * was in scope a moment ago — and, worse, one read at a different instant, so
 * the event could disagree with the invoice it is describing.
 *
 * Absent on the two variants that return before counting: without a price
 * configured, or without a subscription, nothing was ever read.
 */
export type QuantitySyncResult =
  | {
      changed: false;
      reason: 'no_subscription' | 'not_configured' | 'already_correct';
      quantity?: number;
      billable?: number;
    }
  | { changed: true; from: number; to: number; billable: number };

export async function syncAccountQuantity(
  userId: string,
  options: { proration?: 'create_prorations' | 'none' } = {}
): Promise<QuantitySyncResult> {
  if (!isAccountPriceConfigured()) {
    return { changed: false, reason: 'not_configured' };
  }
  if (!stripeSecretKey()) {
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
  // The user's own allowance, not the default. Reading the constant here was
  // the expensive half of a comp done wrong: the gate would let the accounts
  // through while this kept setting a quantity, so the app said free and the
  // invoice disagreed.
  const desired = billableQuantity(billable, await getAccountAllowance(userId));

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
    return { changed: false, reason: 'already_correct', quantity: desired, billable };
  }

  const proration = options.proration ?? 'create_prorations';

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

  return { changed: true, from: current, to: desired, billable };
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
 * Raised when a checkout would sell seats the user's allowance already covers.
 *
 * The sibling of the money guard above, for the other direction. A comped user
 * never reaches here — `checkSocialAccountLimit` returns before anything is
 * parked as pending — so this firing means a caller opened a checkout without
 * asking whether the account cost anything, and charging $5 for a seat the
 * allowance includes is worse than refusing.
 */
export class NothingToBillError extends Error {
  readonly userId: string;

  constructor(userId: string) {
    super('This user\'s allowance covers every connected account; there is nothing to charge for.');
    this.name = 'NothingToBillError';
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
/**
 * Leave the new session as the user's ONLY payable account checkout.
 *
 * Every paywall hit opens a session, and Stripe keeps each one payable for 24h.
 * On 2026-10-10 one user opened seven in five minutes while fighting an
 * Instagram bug (#1651). Paying any two of them would have made two
 * subscriptions: the money guard above only sees a subscription that already
 * exists, and `activatePendingAccounts` overwrites `accountSubscriptionId`, so
 * the first would have billed monthly with nothing pointing at it.
 *
 * ORDER MATTERS. The pending accounts move to the new session first, because
 * the `checkout.session.expired` webhook releases every account still tagged
 * with the expired session's id. Expire first and that webhook throws away
 * the accounts this checkout is charging for. The new session already prices
 * them all (it counts pending docs, not the caller's ids), and activation
 * activates every pending account, so the re-tag only aligns the tag with what
 * the session already covers.
 *
 * Best effort: a failure here is reported, never thrown. Refusing a user's
 * checkout because an OLD session would not expire trades a possible double
 * charge for a certain lost sale, and the activation backstop in
 * `activatePendingAccounts` still flags a second subscription if one appears.
 */
async function supersedeOpenAccountCheckouts(
  stripe: Stripe,
  ctx: { userId: string; customer: string; sessionId: string }
): Promise<void> {
  try {
    const pending = await getAdminDb()
      .collection('social_accounts')
      .where('ownerId', '==', ctx.userId)
      .where('billingState', '==', 'pending_payment')
      .get();
    await Promise.all(
      pending.docs
        .filter((doc) => doc.data().pendingCheckoutSessionId !== ctx.sessionId)
        .map((doc) => doc.ref.update({ pendingCheckoutSessionId: ctx.sessionId }))
    );

    const open = await retryStripeCall(() =>
      stripe.checkout.sessions.list({ customer: ctx.customer, status: 'open', limit: 100 })
    );
    const stale = open.data.filter(
      (s) => s.id !== ctx.sessionId && s.metadata?.flow === ACCOUNT_BILLING_FLOW
    );
    for (const old of stale) {
      // Tagged first so the expired webhook can tell a replaced checkout from
      // one the user walked away from: the user is still in checkout.
      await retryStripeCall(() =>
        stripe.checkout.sessions.update(old.id, {
          metadata: { ...old.metadata, superseded_by: ctx.sessionId },
        })
      );
      await retryStripeCall(() => stripe.checkout.sessions.expire(old.id));
    }
    if (stale.length > 0) {
      log.info('superseded open account checkouts', {
        userId: ctx.userId,
        expired: stale.length,
      });
    }
  } catch (error) {
    await reportServerError(error, 'billing.supersede_checkout', {
      distinctId: ctx.userId,
      $exception_fingerprint: 'billing:supersede_checkout',
    });
  }
}

export async function createAccountCheckoutSession(input: {
  userId: string;
  userEmail: string;
  pendingAccountIds: string[];
  workspaceId: string;
  returnPath?: string;
  /**
   * Which platform walked the user into the price.
   *
   * Required, along with `trigger`, so the funnel cannot lose its attribution
   * silently. A new caller cannot compile without deciding what to put here,
   * which is a stronger guarantee than any test: the tenth OAuth callback
   * someone adds next year has to answer the question at the point it is asked.
   */
  platform: string;
  /** Which user action opened this. See `AccountCheckoutTrigger`. */
  trigger: AccountCheckoutTrigger;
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

  // COUNTED FROM FIRESTORE, not from `pendingAccountIds`. Every caller parks
  // its accounts before getting here, so Firestore holds the true pending set —
  // including any parked by an earlier checkout the user abandoned.
  //
  // Trusting the caller's id list under-charged exactly then: park a 3rd
  // account and leave, park two Facebook pages and leave, park a 6th and leave,
  // then click "4 accounts waiting on payment" and the checkout said $5,
  // because resume-checkout passes the single id it was clicked on. The
  // webhook activates every pending account regardless, so all four went live
  // on a payment for one.
  //
  // Same principle `activatePendingAccounts` already follows: count the
  // documents, never the id list.
  const pending = await countPendingAccounts(input.userId);
  // The user's own allowance, so a partner deal is quoted at the price they
  // were given rather than at the default.
  const quantity = billableQuantity(
    billable + Math.max(pending, input.pendingAccountIds.length),
    await getAccountAllowance(input.userId)
  );

  // `Math.max(1, …)` used to sit here, which was harmless while the allowance
  // was a constant every caller had already crossed. With a per-user allowance
  // it would round a comped user's zero seats up to one and charge them, so
  // the floor is a refusal now.
  if (quantity < 1) {
    throw new NothingToBillError(input.userId);
  }

  const returnTo =
    input.returnPath ?? `/workspace/${input.workspaceId}/connections`;

  const session = await retryStripeCall(() =>
    stripe.checkout.sessions.create({
      mode: 'subscription',
      allowed_payment_method_types: ['card'],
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
      // The per-account price is USD only, so Adaptive Pricing shows and
      // charges it in the buyer's local currency, converted. On here, not
      // left to the account default (#3550).
      adaptive_pricing: { enabled: true },
      metadata: {
        firebase_uid: input.userId,
        flow: ACCOUNT_BILLING_FLOW,
        pending_account_ids: input.pendingAccountIds.join(','),
      },
      subscription_data: {
        // Pinned, because the API version this SDK targets flipped the default.
        // Subscriptions created under 2025-09-30.clover or newer default to
        // `flexible` billing mode, which computes prorations and credits
        // differently from `classic` — and this flow prorates on every account
        // added or removed mid-cycle, so it is exactly where the difference
        // would show up. Every subscription already live in prd is classic.
        // Adopting flexible is a billing decision with its own testing, not a
        // side effect of a version bump.
        billing_mode: { type: 'classic' },
        // No `billing_cycle_anchor`. The cycle starts the moment they subscribe
        // and renews on that date — the anniversary model every per-seat SaaS
        // uses, and Stripe's own default.
        //
        // An anchor to the 1st was tried and removed. It created a stub period
        // between subscribing and the 1st that had to be priced somehow, and
        // every answer was wrong: charge it and Checkout shows a different
        // amount to every customer; give it away and you have shipped an
        // unadvertised trial of 0-31 days depending on the signup date; defer
        // it and the first invoice exceeds the advertised price. Removing the
        // anchor removes the stub period, so the question stops being asked.
        //
        // The free allowance is what makes charging here correct: two accounts
        // cost nothing, so anyone reaching this screen has chosen to buy.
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

  await supersedeOpenAccountCheckouts(stripe, {
    userId: input.userId,
    customer,
    sessionId: session.id,
  });

  // THE funnel entry, and the only one. Every path that can open a checkout —
  // eleven OAuth callbacks via `provisionPaidAccount`, three pickers and the
  // resume banner via `resolveSelectionBilling` — arrives here, so one emit
  // covers all of them and none can be added later without passing a `trigger`.
  //
  // Emitted server-side because the redirect that follows is a full page
  // navigation: a browser event fired next to it races the unload and is lost
  // exactly when the user is furthest down the funnel.
  //
  // Nothing in the synced Stripe warehouse records a session, so a checkout the
  // user never completes is invisible there. This is the only trace it happened.
  await captureAccountCheckoutStarted({
    userId: input.userId,
    platform: input.platform,
    trigger: input.trigger,
    quantity,
    billableAccounts: billable,
    pendingAccounts: pending,
    workspaceId: input.workspaceId,
    checkoutSessionId: session.id,
    stripeCustomerId: customer,
  });

  return { url: session.url, sessionId: session.id };
}
