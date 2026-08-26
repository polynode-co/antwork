import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { SubscriptionService } from '@/services/subscription-service';
import { getBillingModel } from '@/lib/billing/billing-model';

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

    // Get subscription data using SubscriptionService (uses Admin SDK)
    let subscription = await SubscriptionService.getUserSubscription(userId);

    // Auto-recovery: if Firestore has no subscription, try syncing from Stripe
    if (!subscription) {
      const recovered = await SubscriptionService.syncSubscriptionFromStripe(userId);
      if (recovered) {
        subscription = recovered;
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
      isStale,
      lastSyncedAt: lastSyncedAt?.toISOString() || null,
    }, { status: 200 });

  } catch (error) {
    return serverErrorResponse(error, 'api.user.subscription');
  }
}
