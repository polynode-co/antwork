import Stripe from 'stripe';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { retryStripeCall } from '@/lib/stripe-retry';
import { reportServerError } from '@/lib/server-error-reporting';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { isBillableAccount, isPausedAccount } from '@/lib/socials/billable-account';
import {
  pausedAccountBillingFields,
  unpausedAccountBillingFields,
} from '@/lib/socials/account-billing';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { getBillingModel } from './billing-model';
import { PLANS, activeTrialEnd, hasPaidPro, resolvePlanEntitlements, trialEnd } from './entitlements';
import {
  getExtraAccountPriceId,
  getProPriceId,
  plansPriceKind,
  type ProInterval,
} from './plans-price-ids';

/**
 * The Pro subscription of the Free/Pro plans (pricing v2).
 *
 * Stripe holds the truth; the user document mirrors what the app needs to
 * decide limits without a Stripe call (`proSubscriptionId`, `proStatus`,
 * `proInterval`, `proCurrentPeriodEnd`). The no-card trial is not here: it is a
 * date on the user document (`proTrialEndsAt`) and never touches Stripe.
 *
 * Every subscription made here carries `metadata.flow = PRO_PLAN_FLOW`, which is
 * how the webhook keeps it away from the legacy plan handlers.
 */
export const PRO_PLAN_FLOW = 'pro_plan';

/** Stripe statuses after which the subscription can never be live again. */
const ENDED_STATUSES = new Set(['canceled', 'incomplete_expired', 'unpaid']);

function stripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2026-08-26.dahlia' });
}

export class AlreadyOnProError extends Error {
  constructor(userId: string) {
    super(`User ${userId} already has a live Pro subscription`);
    this.name = 'AlreadyOnProError';
  }
}

/** Accounts the user holds, oldest first: billable ones and ones paused by the plan. */
async function accountsByAge(userId: string) {
  const snapshot = await getAdminDb()
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .get();
  const age = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = doc.data();
    const stamp = (data.firstConnectedAt ?? data.connectedAt ?? data.createdAt) as
      | Timestamp
      | undefined;
    return stamp?.toMillis?.() ?? 0;
  };
  const sorted = [...snapshot.docs].sort((a, b) => age(a) - age(b));
  return {
    live: sorted.filter((doc) => isBillableAccount(doc.data())),
    paused: sorted.filter((doc) => isPausedAccount(doc.data())),
  };
}

/** Accounts above Pro's included 10, which Stripe bills one by one. */
export function extraAccountQuantity(liveAccounts: number): number {
  return Math.max(0, liveAccounts - PLANS.pro.accounts);
}

/** Checkout for Pro, monthly or yearly. Extra accounts are added at the count held now. */
export async function createProCheckoutSession(input: {
  userId: string;
  userEmail: string;
  interval: ProInterval;
  returnPath?: string;
}): Promise<{ url: string; sessionId: string }> {
  const db = getAdminDb();
  const user = (await db.collection('users').doc(input.userId).get()).data();
  // One Pro subscription per user. A second checkout would bill twice.
  if (hasPaidPro(user)) throw new AlreadyOnProError(input.userId);

  const stripe = stripeClient();
  const customer = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
    userId: input.userId,
    userEmail: input.userEmail,
  });

  const { live, paused } = await accountsByAge(input.userId);
  // Paused accounts come back when Pro starts, so they are billed from the start.
  const extras = extraAccountQuantity(live.length + paused.length);
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    { price: getProPriceId(input.interval), quantity: 1 },
  ];
  if (extras > 0) {
    lineItems.push({ price: getExtraAccountPriceId(input.interval), quantity: extras });
  }

  const returnTo = input.returnPath ?? '/home';
  const metadata = { firebase_uid: input.userId, flow: PRO_PLAN_FLOW };
  const session = await retryStripeCall(() =>
    stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      line_items: lineItems,
      success_url: `${process.env.APP_URL}${returnTo}?success=pro_started`,
      cancel_url: `${process.env.APP_URL}${returnTo}?error=pro_cancelled`,
      metadata,
      // Pinned for the reason `createAccountCheckoutSession` gives: prorations
      // on added accounts must behave like every live subscription.
      subscription_data: { billing_mode: { type: 'classic' }, metadata },
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      automatic_tax: { enabled: true },
      customer_update: { address: 'auto', name: 'auto' },
      tax_id_collection: { enabled: true },
      payment_method_collection: 'always',
    })
  );
  if (!session.url) throw new Error('Stripe returned a checkout session without a url');

  await captureServer(input.userId, EVENTS.PRO_CHECKOUT_STARTED, {
    interval: input.interval,
    extra_accounts: extras,
  });
  return { url: session.url, sessionId: session.id };
}

/** Whether a Stripe subscription belongs to the Free/Pro plans. */
export function isProPlanSubscription(subscription: Stripe.Subscription): boolean {
  return subscription.metadata?.flow === PRO_PLAN_FLOW;
}

/**
 * Mirror a Pro subscription onto the user document, then bring the user's
 * accounts in line with what they are now entitled to.
 *
 * Handles created, updated and deleted alike. A stale event for an older
 * subscription never overwrites a newer one: the stored id wins unless this
 * event is for it or nothing is stored.
 */
export async function syncProSubscription(subscription: Stripe.Subscription): Promise<void> {
  const userId = subscription.metadata?.firebase_uid;
  if (!userId) {
    await reportServerError(new Error('Pro subscription without firebase_uid'), 'billing.pro_sync', {
      subscriptionId: subscription.id,
    });
    return;
  }
  const userRef = getAdminDb().collection('users').doc(userId);
  const user = (await userRef.get()).data();
  const storedId = user?.proSubscriptionId as string | undefined;
  if (storedId && storedId !== subscription.id && hasPaidPro(user)) {
    return;
  }

  const proItem = subscription.items.data.find(
    (item) => plansPriceKind(item.price.id)?.item === 'pro'
  );
  const interval = plansPriceKind(proItem?.price.id)?.interval ?? null;
  const periodEnd = proItem?.current_period_end;
  const wasLive = hasPaidPro(user);

  await userRef.update({
    proSubscriptionId: subscription.id,
    proStatus: subscription.status,
    ...(interval ? { proInterval: interval } : {}),
    ...(periodEnd ? { proCurrentPeriodEnd: Timestamp.fromMillis(periodEnd * 1000) } : {}),
    // Paying ends the trial: Pro starts now and the trial days are not added
    // on. Set to now rather than deleted, so the trial cannot be re-derived
    // from the signup date if Pro is later cancelled.
    ...(subscription.status === 'active' && trialEnd(user) !== null && trialEnd(user)! > Date.now()
      ? { proTrialEndsAt: Timestamp.now() }
      : {}),
    updatedAt: Timestamp.now(),
  });

  const live = !ENDED_STATUSES.has(subscription.status) && subscription.status !== 'incomplete';
  if (live && !wasLive) {
    await captureServer(
      userId,
      EVENTS.PRO_SUBSCRIBED,
      { interval, during_trial: activeTrialEnd(user) !== null },
      { set: { billing_model: 'plans', plan_tier: 'pro', is_paying: true } }
    );
  }
  if (!live && wasLive) {
    await captureServer(
      userId,
      EVENTS.PRO_ENDED,
      { status: subscription.status },
      { set: { billing_model: 'plans', plan_tier: 'free', is_paying: false } }
    );
  }

  await enforcePlanAccountLimit(userId, subscription);
}

/**
 * Pause or restore accounts so the user holds what their tier allows.
 *
 * Free keeps its 3 oldest accounts and the trial its 10 oldest; the newest
 * ones above that are paused (`pausedAccountBillingFields`), which stops them
 * publishing but keeps their tokens, so paying brings them straight back. Paid
 * Pro pauses nothing: accounts above 10 are billed as extras instead.
 *
 * Only for `plans` users. Returns what moved.
 */
export async function enforcePlanAccountLimit(
  userId: string,
  /** The live subscription, when the caller already has it (the webhook). */
  subscription?: Stripe.Subscription
): Promise<{ paused: number; restored: number }> {
  if ((await getBillingModel(userId)) !== 'plans') return { paused: 0, restored: 0 };
  const db = getAdminDb();
  const userSnap = await db.collection('users').doc(userId).get();
  const entitlements = resolvePlanEntitlements(
    userSnap.data(),
    Date.now(),
    userSnap.createTime ? userSnap.createTime.toMillis() : null
  );
  const limit =
    entitlements.tier === 'pro' || entitlements.accountLimit === null
      ? Infinity
      : entitlements.accountLimit;

  const { live, paused } = await accountsByAge(userId);
  const workspaces = new Set<string>();
  let pausedCount = 0;
  let restoredCount = 0;

  if (live.length > limit) {
    for (const doc of live.slice(limit)) {
      await doc.ref.update(pausedAccountBillingFields());
      pausedCount += 1;
      const ws = doc.data().workspaceId as string | undefined;
      if (ws) workspaces.add(ws);
    }
  } else if (paused.length > 0) {
    const room = limit - live.length;
    for (const doc of paused.slice(0, room === Infinity ? paused.length : room)) {
      await doc.ref.update(unpausedAccountBillingFields());
      restoredCount += 1;
      const ws = doc.data().workspaceId as string | undefined;
      if (ws) workspaces.add(ws);
    }
  }

  // The MCP service caches account lists against this stamp.
  for (const ws of workspaces) {
    await db.collection('workspaces').doc(ws).update({ connectionsModifiedAt: Timestamp.now() });
  }
  if (pausedCount > 0) {
    await captureServer(userId, EVENTS.PLAN_ACCOUNTS_PAUSED, {
      paused: pausedCount,
      tier: entitlements.tier,
    });
  }
  if (entitlements.tier === 'pro') await syncExtraAccounts(userId, subscription);
  return { paused: pausedCount, restored: restoredCount };
}

/**
 * Set the extra-account item on a live Pro subscription to the accounts above 10.
 * Absolute, so repeating it is harmless. A no-op without paid Pro.
 */
export async function syncExtraAccounts(
  userId: string,
  known?: Stripe.Subscription
): Promise<{ changed: boolean; quantity: number }> {
  const db = getAdminDb();
  const user = (await db.collection('users').doc(userId).get()).data();
  if (!hasPaidPro(user)) return { changed: false, quantity: 0 };
  const { live } = await accountsByAge(userId);
  const quantity = extraAccountQuantity(live.length);

  const stripe = stripeClient();
  const subscription =
    known && known.id === user!.proSubscriptionId
      ? known
      : await retryStripeCall(() => stripe.subscriptions.retrieve(user!.proSubscriptionId as string));
  const extraItem = subscription.items.data.find(
    (item) => plansPriceKind(item.price.id)?.item === 'extra_account'
  );
  const interval = (user?.proInterval as ProInterval | undefined) ?? 'month';

  if (!extraItem && quantity === 0) return { changed: false, quantity };
  if (extraItem && (extraItem.quantity ?? 0) === quantity) return { changed: false, quantity };

  if (!extraItem) {
    await retryStripeCall(() =>
      stripe.subscriptionItems.create({
        subscription: subscription.id,
        price: getExtraAccountPriceId(interval),
        quantity,
        proration_behavior: 'create_prorations',
      })
    );
  } else if (quantity === 0) {
    await retryStripeCall(() =>
      stripe.subscriptionItems.del(extraItem.id, { proration_behavior: 'create_prorations' })
    );
  } else {
    await retryStripeCall(() =>
      stripe.subscriptionItems.update(extraItem.id, {
        quantity,
        proration_behavior: 'create_prorations',
      })
    );
  }
  return { changed: true, quantity };
}
