import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { SubscriptionService } from '@/services/subscription-service';
import { getBillingModel } from '@/lib/billing/billing-model';
import { getAccountAllowance } from '@/lib/billing/account-allowance-server';
import { getPlansSummary } from '@/lib/billing/plans-summary';
import { getAdminDb } from '@/lib/firebase-admin';
import { isBillingOff } from '@/lib/billing/billing-off';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Is there a card on file for per-account billing?
 *
 * Read straight off the user document rather than from Stripe: the picker uses
 * it only to phrase a button, and the server re-checks with
 * `getLiveAccountSubscription` before charging anything. A stale `true` here
 * costs a slightly wrong verb, never a wrong charge.
 */
async function hasAccountSubscription(userId: string): Promise<boolean> {
  try {
    const doc = await getAdminDb().collection('users').doc(userId).get();
    return Boolean(doc.data()?.accountSubscriptionId);
  } catch (error) {
    // Swallows, like every other read in this route: `SubscriptionProvider`
    // throws on any non-OK response and wraps the whole authenticated shell, so
    // a 500 here is an error overlay in front of the product, not a degraded
    // button.
    //
    // Degrades to FALSE on purpose. False makes the picker promise a payment
    // step that may not come, which is a slightly wrong word. True would let it
    // promise no payment step and then open Stripe — the bait and switch this
    // whole surface exists to avoid.
    await reportServerError(error, 'billing.has_account_subscription', {
      distinctId: userId,
    });
    return false;
  }
}

// Force dynamic rendering
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult; // Return error response
    }

    const { userId } = authResult;

    // Billing off (`billing-off.ts`): no Stripe to ask, and everyone is the
    // unlimited comp. `billingOff` tells the app shell to show no plan page,
    // invoices or checkout.
    if (isBillingOff()) {
      return NextResponse.json({
        userId,
        stripeCustomerId: '',
        subscriptionId: '',
        subscriptionStatus: 'active',
        plan: 'free',
        cancelAtPeriodEnd: false,
        billingModel: 'plans',
        billingOff: true,
        accountAllowance: null,
        hasAccountSubscription: false,
        plans: await getPlansSummary(userId),
        isStale: false,
        lastSyncedAt: null,
      }, { status: 200 });
    }

    // Get subscription data using SubscriptionService (uses Admin SDK)
    let subscription = await SubscriptionService.getUserSubscription(userId);

    // Auto-recovery: if Firestore has no subscription, try syncing from Stripe
    if (!subscription) {
      const recovered = await SubscriptionService.syncSubscriptionFromStripe(userId);
      if (recovered) {
        subscription = recovered;
      } else if ((await getBillingModel(userId)) === 'plans') {
        // A plans user whose document never got the old `plan` /
        // `subscriptionStatus` stamp (an AI-first signup's skeleton doc, a
        // trial): their plan is the plans summary, not those fields. Answering
        // `null` here dropped `billingModel` and `plans` too, so Connections
        // fell back to the legacy account limit and disabled Connect for
        // trial users with two accounts (#2903).
        return NextResponse.json({
          userId,
          stripeCustomerId: '',
          subscriptionId: '',
          subscriptionStatus: 'active',
          plan: 'free',
          cancelAtPeriodEnd: false,
          billingModel: 'plans',
          accountAllowance: await getAccountAllowance(userId),
          hasAccountSubscription: await hasAccountSubscription(userId),
          plans: await getPlansSummary(userId),
          isStale: false,
          lastSyncedAt: null,
        }, { status: 200 });
      } else {
        return NextResponse.json(null, { status: 200 });
      }
    }

    // Check if data is stale
    const isStale = await SubscriptionService.isSubscriptionDataStale(userId);
    const lastSyncedAt = await SubscriptionService.getLastSyncedAt(userId);

    // If subscription is canceled/incomplete_expired and stale, the user may have renewed
    // Await the sync so we can return fresh data
    const isCanceledOrExpired = ['canceled', 'incomplete_expired'].includes(subscription.subscriptionStatus);
    if (isCanceledOrExpired && isStale) {
      const refreshed = await SubscriptionService.syncSubscriptionFromStripe(userId);
      if (refreshed) {
        subscription = refreshed;
        // Re-check staleness after refresh
        const refreshedLastSyncedAt = await SubscriptionService.getLastSyncedAt(userId);
        return NextResponse.json({
          ...subscription,
          billingModel: await getBillingModel(userId),
          accountAllowance: await getAccountAllowance(userId),
          hasAccountSubscription: await hasAccountSubscription(userId),
          plans: await getPlansSummary(userId),
          isStale: false,
          lastSyncedAt: refreshedLastSyncedAt?.toISOString() || null,
        }, { status: 200 });
      }
    } else if (isStale) {
      // Fire-and-forget background sync for stale but non-canceled subscriptions
      // Don't await — return current data immediately
      SubscriptionService.syncSubscriptionFromStripe(userId).catch(() => {
        // error-reporting: log-only — and unreachable. `syncSubscriptionFromStripe`
        // catches everything and returns null (it reports through
        // `subscription.sync_from_stripe` itself), so this promise cannot
        // reject. Kept as a guard in case that contract changes; reporting here
        // would have been a second issue for a failure already filed, sent on a
        // path where the response has already been written and Cloud Run has
        // taken the CPU back.
      });
    }

    // Read here rather than trusting the subscription object: the paid path
    // builds it from `convertStripeSubscription`, which knows nothing about the
    // user document. Resolved once, at the boundary, so every path agrees.
    const billingModel = await getBillingModel(userId);

    return NextResponse.json({
      ...subscription,
      billingModel,
      // The number every paywall surface prices against. Sent rather than
      // assumed, because the client's copy of `FREE_ACCOUNT_ALLOWANCE` cannot
      // know about a comp and would show a price the server will not charge.
      accountAllowance: await getAccountAllowance(userId),
      hasAccountSubscription: await hasAccountSubscription(userId),
      // Free/Pro plans: tier, limits and usage for the meter and the upgrade
      // dialog. `null` for every other billing model.
      plans: await getPlansSummary(userId),
      isStale,
      lastSyncedAt: lastSyncedAt?.toISOString() || null,
    }, { status: 200 });

  } catch (error) {
    return serverErrorResponse(error, 'api.user.subscription');
  }
}
