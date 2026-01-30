import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * POST /api/stripe/end-trial
 * End the user's trial immediately and start their paid subscription
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    // Initialize Stripe
    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: 'Stripe configuration missing' },
        { status: 500 }
      );
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });

    // Get the user's subscription data from Firestore
    const adminDb = getAdminDb();
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();

    const subscriptionId = userData?.subscriptionId;
    const subscriptionStatus = userData?.subscriptionStatus;

    if (!subscriptionId) {
      return NextResponse.json(
        { error: 'NO_SUBSCRIPTION', errorCode: 'NO_SUBSCRIPTION' },
        { status: 400 }
      );
    }

    // Verify the user is actually on trial
    if (subscriptionStatus !== 'trialing') {
      return NextResponse.json(
        { error: 'NOT_ON_TRIAL', errorCode: 'NOT_ON_TRIAL' },
        { status: 400 }
      );
    }

    // End the trial immediately by setting trial_end to 'now'
    // This will convert the subscription to active and start billing
    const updatedSubscription = await stripe.subscriptions.update(subscriptionId, {
      trial_end: 'now',
    });

    // The webhook will handle updating Firestore, but we can also update immediately
    // for a faster UI response
    // Reset AI credits to 0 since trial credits don't carry over to paid subscription
    await adminDb.collection('users').doc(userId).update({
      subscriptionStatus: updatedSubscription.status,
      trialEnd: null, // Clear trial end date
      aiCreditsUsed: 0, // Reset AI credits - trial usage doesn't count against paid subscription
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      subscriptionStatus: updatedSubscription.status,
      message: 'Trial ended. Your subscription is now active.',
    });
  } catch (error) {
    console.error('Error ending trial:', error);

    // Handle Stripe-specific errors
    if (error instanceof Stripe.errors.StripeError) {
      return NextResponse.json(
        { error: error.message, errorCode: 'STRIPE_ERROR' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: 'Failed to end trial', errorCode: 'UNKNOWN_ERROR' },
      { status: 500 }
    );
  }
}
