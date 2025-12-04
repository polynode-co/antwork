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

    return NextResponse.json(subscription, { status: 200 });

  } catch (error) {
    console.error('Error fetching subscription data:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

