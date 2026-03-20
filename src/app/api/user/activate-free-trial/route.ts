import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { TRIAL_PERIOD_DAYS } from '@/lib/stripe-config';

const adminDb = getAdminDb();

/**
 * POST /api/user/activate-free-trial
 *
 * Creates a synthetic "trialing" subscription record so the user
 * can access the app without paying upfront.
 *
 * This is a temporary endpoint used when NEXT_PUBLIC_SKIP_PAYMENT_STEP=true.
 * The subscription record uses a `free_trial_` prefix on subscriptionId
 * so it can be distinguished from real Stripe subscriptions.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    // Check if user already has a subscription
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();

    if (userData?.subscriptionStatus && ['active', 'trialing'].includes(userData.subscriptionStatus)) {
      // Already has an active subscription — just allow through
      return NextResponse.json({ success: true, message: 'Already has active subscription' });
    }

    const now = new Date();
    const trialEnd = new Date(now.getTime() + TRIAL_PERIOD_DAYS * 24 * 60 * 60 * 1000);
    const nowTimestamp = admin.firestore.Timestamp.fromDate(now);
    const trialEndTimestamp = admin.firestore.Timestamp.fromDate(trialEnd);

    // Write free trial subscription record directly to Firestore
    // Using free_trial_ prefix so we can distinguish from real Stripe subscriptions
    await adminDb.collection('users').doc(userId).set({
      uid: userId,
      subscriptionId: `free_trial_${userId}`,
      subscriptionStatus: 'trialing',
      stripeCustomerId: '',
      plan: 'starter',
      currentPeriodStart: nowTimestamp,
      currentPeriodEnd: trialEndTimestamp,
      trialEnd: trialEndTimestamp,
      trialStartDate: nowTimestamp,
      trialEndDate: trialEndTimestamp,
      cancelAtPeriodEnd: false,
      updatedAt: nowTimestamp,
      lastSyncedAt: nowTimestamp,
    }, { merge: true });

    console.log(`[Free Trial] Activated for user ${userId}, expires ${trialEnd.toISOString()}`);

    return NextResponse.json({
      success: true,
      trialEnd: trialEnd.toISOString(),
    });
  } catch (error) {
    console.error('[Free Trial] Error activating:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to activate free trial' },
      { status: 500 }
    );
  }
}
