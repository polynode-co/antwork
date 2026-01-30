import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { SubscriptionService } from '@/services/subscription-service';

const adminDb = getAdminDb();

/**
 * GET /api/user/pay-as-you-go
 * Get the current pay-as-you-go status for the user
 */
export async function GET(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const { userId } = authResult;

    // Get user's pay-as-you-go status
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();
    const payAsYouGoEnabled = userData?.payAsYouGoEnabled === true;

    return NextResponse.json({
      success: true,
      payAsYouGoEnabled,
    });
  } catch (error) {
    console.error('Error getting pay-as-you-go status:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to get pay-as-you-go status' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/user/pay-as-you-go
 * Toggle pay-as-you-go for the user
 *
 * Body: { enabled: boolean }
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const { userId } = authResult;

    // Get subscription status to check if user is trialing
    const subscription = await SubscriptionService.getUserSubscription(userId);
    const subscriptionStatus = subscription?.subscriptionStatus;

    // Trial users cannot enable pay-as-you-go
    if (subscriptionStatus === 'trialing') {
      return NextResponse.json(
        { error: 'TRIAL_NOT_ALLOWED', errorCode: 'TRIAL_NOT_ALLOWED' },
        { status: 400 }
      );
    }

    // Parse request body
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const { enabled } = body;
    if (typeof enabled !== 'boolean') {
      return NextResponse.json(
        { error: 'Invalid request: enabled must be a boolean' },
        { status: 400 }
      );
    }

    // Update user's pay-as-you-go status
    await adminDb.collection('users').doc(userId).update({
      payAsYouGoEnabled: enabled,
      payAsYouGoUpdatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      payAsYouGoEnabled: enabled,
      message: enabled
        ? 'Pay as you go enabled. Additional AI credits will be billed at €0.02 per credit.'
        : 'Pay as you go disabled. AI features will be unavailable when credits are exhausted.',
    });
  } catch (error) {
    console.error('Error updating pay-as-you-go status:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update pay-as-you-go status' },
      { status: 500 }
    );
  }
}
