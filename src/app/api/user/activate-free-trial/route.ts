import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { TRIAL_PERIOD_DAYS } from '@/lib/stripe-config';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { getMonthlyPriceId } from '@/lib/stripe-price-ids';

const adminDb = getAdminDb();

/**
 * POST /api/user/activate-free-trial
 *
 * Creates a real Stripe customer + subscription with a trial period
 * on the starter plan. No payment method is required during the trial.
 *
 * This gives us consistent sub_* subscription IDs and the Stripe webhook
 * handles saving the subscription to Firestore automatically.
 *
 * This is a temporary endpoint used when NEXT_PUBLIC_SKIP_PAYMENT_STEP=true.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;
    const userEmail = authResult.decodedToken.email || '';
    const userName = authResult.decodedToken.name || '';

    // Check if user already has a subscription
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();

    if (userData?.subscriptionStatus && ['active', 'trialing'].includes(userData.subscriptionStatus)) {
      return NextResponse.json({ success: true, message: 'Already has active subscription' });
    }

    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: 'Stripe configuration missing' },
        { status: 500 }
      );
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });

    // Get or create Stripe customer
    let stripeCustomerId = userData?.stripeCustomerId || '';
    if (!stripeCustomerId || !stripeCustomerId.startsWith('cus_')) {
      stripeCustomerId = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
        userId,
        userEmail,
        userName,
        metadata: { free_trial: 'true' },
      });
      console.log(`[Free Trial] Created Stripe customer ${stripeCustomerId} for user ${userId}`);
    }

    // Create a real Stripe subscription with trial — no payment method needed
    const starterPriceId = getMonthlyPriceId('starter');
    const trialEnd = Math.floor(Date.now() / 1000) + TRIAL_PERIOD_DAYS * 24 * 60 * 60;

    const subscription = await stripe.subscriptions.create({
      customer: stripeCustomerId,
      items: [{ price: starterPriceId }],
      trial_end: trialEnd,
      payment_settings: {
        save_default_payment_method: 'off',
      },
      trial_settings: {
        end_behavior: {
          // Cancel the subscription if no payment method when trial ends
          missing_payment_method: 'cancel',
        },
      },
      metadata: {
        firebase_uid: userId,
        free_trial: 'true',
      },
    });

    console.log(`[Free Trial] Created Stripe subscription ${subscription.id} for user ${userId}, trial ends ${new Date(trialEnd * 1000).toISOString()}`);

    // Save subscription to Firestore immediately (webhook will also update, but this avoids latency)
    const now = admin.firestore.Timestamp.now();
    const trialEndDate = admin.firestore.Timestamp.fromDate(new Date(trialEnd * 1000));

    await adminDb.collection('users').doc(userId).set({
      uid: userId,
      subscriptionId: subscription.id,
      subscriptionStatus: subscription.status, // 'trialing'
      stripeCustomerId,
      plan: 'starter',
      currentPeriodStart: now,
      currentPeriodEnd: trialEndDate,
      trialEnd: trialEndDate,
      trialStartDate: now,
      trialEndDate: trialEndDate,
      cancelAtPeriodEnd: false,
      updatedAt: now,
      lastSyncedAt: now,
    }, { merge: true });

    return NextResponse.json({
      success: true,
      subscriptionId: subscription.id,
      trialEnd: new Date(trialEnd * 1000).toISOString(),
      stripeCustomerId,
    });
  } catch (error) {
    console.error('[Free Trial] Error activating:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to activate free trial' },
      { status: 500 }
    );
  }
}
