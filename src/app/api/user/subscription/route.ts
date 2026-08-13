import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { SubscriptionService } from '@/services/subscription-service';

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
          isStale: false,
          lastSyncedAt: refreshedLastSyncedAt?.toISOString() || null,
        }, { status: 200 });
      }
    } else if (isStale) {
      // Fire-and-forget background sync for stale but non-canceled subscriptions
      // Don't await — return current data immediately
      SubscriptionService.syncSubscriptionFromStripe(userId).catch((err) => {
        // Reported. Nothing awaits this, so a failure here is the definition of
        // invisible: the response already went out with stale data and the user
        // sees a plan that quietly drifts from what Stripe thinks they have.
        void reportServerError(err, 'api.user.subscription_background_sync', {
          distinctId: userId,
        });
      });
    }

    return NextResponse.json({
      ...subscription,
      isStale,
      lastSyncedAt: lastSyncedAt?.toISOString() || null,
    }, { status: 200 });

  } catch (error) {
    return serverErrorResponse(error, 'api.user.subscription');
  }
}
