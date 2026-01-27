import { NextRequest, NextResponse } from 'next/server';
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
    const subscription = await SubscriptionService.getUserSubscription(userId);

    // Return null if no subscription exists (important for client-side checks)
    if (!subscription) {
      return NextResponse.json(null, { status: 200 });
    }

    // Check if data is stale
    const isStale = await SubscriptionService.isSubscriptionDataStale(userId);
    const lastSyncedAt = await SubscriptionService.getLastSyncedAt(userId);

    return NextResponse.json({
      ...subscription,
      isStale,
      lastSyncedAt: lastSyncedAt?.toISOString() || null,
    }, { status: 200 });

  } catch (error) {
    console.error('Error fetching subscription data:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

