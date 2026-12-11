import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';

const adminDb = getAdminDb();

/**
 * POST /api/user/activate-free-plan
 *
 * Activates the permanent free plan for a user. No Stripe customer or
 * subscription is created — free users live entirely in Firestore.
 * They can upgrade to a paid plan later via Stripe Checkout.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    // Check if user already has an active subscription
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();

    if (userData?.subscriptionStatus === 'active') {
      return NextResponse.json({ success: true, message: 'Already has active plan' });
    }

    // Activate the free plan — no Stripe involvement
    const now = Timestamp.now();

    await adminDb.collection('users').doc(userId).set({
      uid: userId,
      plan: 'free',
      subscriptionStatus: 'active',
      subscriptionId: null,
      stripeCustomerId: userData?.stripeCustomerId || null, // preserve if they had one
      cancelAtPeriodEnd: false,
      updatedAt: now,
    }, { merge: true });

    console.log(`[Free Plan] Activated free plan for user ${userId}`);

    return NextResponse.json({
      success: true,
      plan: 'free',
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.activate_free_plan', {
      body: { error: error instanceof Error ? error.message : 'Failed to activate free plan' },
    });
  }
}
