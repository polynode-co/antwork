import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { SubscriptionService } from '@/services/subscription-service';

// Map plan IDs to monthly Stripe price IDs
const PLAN_TO_PRICE_ID: Record<string, string> = {
  starter: 'price_1SNXfQAwJiqMayH6ouSBRCQz', // Starter Monthly
  growth: 'price_1SNXfRAwJiqMayH6Hdy0Khec', // Growth Monthly
  business: 'price_1SNXfSAwJiqMayH6NXUDDBD7', // Business Monthly
  agency: 'price_1SNXfTAwJiqMayH6zSOr9Kav', // Agency Monthly
};

export async function POST(request: NextRequest) {
  try {
    // Verify Firebase auth token
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Unauthorized - No token provided' },
        { status: 401 }
      );
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(token);
    } catch (error) {
      console.error('Token verification failed:', error);
      return NextResponse.json(
        { error: 'Unauthorized - Invalid token' },
        { status: 401 }
      );
    }

    const userId = decodedToken.uid;
    
    // Get the setupIntentId and plan from request body
    const body = await request.json();
    const { setupIntentId, plan } = body;
    
    console.log('🔍 Confirming payment for user:', userId, 'SetupIntent:', setupIntentId, 'Plan:', plan);

    // Validate plan
    if (!plan || !PLAN_TO_PRICE_ID[plan]) {
      return NextResponse.json(
        { error: 'Invalid or missing plan selection' },
        { status: 400 }
      );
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

    // Get user's Stripe customer ID
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const userData = userDoc.data();
    const customerId = userData?.stripeCustomerId;

    if (!customerId) {
      return NextResponse.json(
        { error: 'No customer ID found' },
        { status: 400 }
      );
    }

    // Retrieve the specific SetupIntent
    let setupIntent;
    if (setupIntentId) {
      setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
      console.log('🔍 Retrieved SetupIntent:', setupIntent.id, 'Status:', setupIntent.status);
    } else {
      // Fallback: get the most recent SetupIntent for this customer
      console.log('⚠️ No setupIntentId provided, falling back to latest');
      const setupIntents = await stripe.setupIntents.list({
        customer: customerId,
        limit: 1,
      });
      
      if (setupIntents.data.length === 0) {
        console.error('No setup intents found for customer:', customerId);
        return NextResponse.json(
          { error: 'No payment setup found. Please try again.' },
          { status: 400 }
        );
      }
      
      setupIntent = setupIntents.data[0];
      console.log('🔍 Found latest SetupIntent:', setupIntent.id, 'Status:', setupIntent.status);
    }

    if (setupIntent.status !== 'succeeded') {
      console.error('Setup intent not succeeded:', setupIntent.id, 'Status:', setupIntent.status);
      return NextResponse.json(
        { error: `Payment setup ${setupIntent.status}. Please complete the payment setup.` },
        { status: 400 }
      );
    }

    const paymentMethodId = setupIntent.payment_method;

    if (!paymentMethodId) {
      console.error('No payment method attached to setup intent:', setupIntent.id);
      return NextResponse.json(
        { error: 'No payment method found. Please try again.' },
        { status: 400 }
      );
    }

    console.log('✅ Payment method found:', paymentMethodId);

    // Get the price ID for the selected plan
    const priceId = PLAN_TO_PRICE_ID[plan];
    if (!priceId) {
      return NextResponse.json(
        { error: 'Invalid plan selected' },
        { status: 400 }
      );
    }

    console.log('🔍 Creating subscription with plan:', plan, 'priceId:', priceId);

    // Set the payment method as the default for the customer
    await stripe.customers.update(customerId, {
      invoice_settings: {
        default_payment_method: paymentMethodId as string,
      },
    });

    // Create a subscription with 7-day trial
    // Note: For subscriptions with trials, Stripe creates them immediately in "trialing" status
    // and will automatically charge the default payment method when the trial ends
    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      items: [
        {
          price: priceId,
        },
      ],
      payment_settings: {
        payment_method_types: ['card'],
        save_default_payment_method: 'on_subscription',
      },
      trial_period_days: 7,
      metadata: {
        firebase_uid: userId,
        user_id: userId,
        plan: plan,
      },
    });

    console.log('✅ Subscription created:', subscription.id, 'Status:', subscription.status);

    // Calculate trial dates (7 days from now)
    const trialStartDate = new Date();
    const trialEndDate = new Date();
    if (subscription.trial_end) {
      trialEndDate.setTime(subscription.trial_end * 1000);
    } else {
      trialEndDate.setDate(trialEndDate.getDate() + 7);
    }

    // Convert subscription to our format and save to Firestore
    const customer = await stripe.customers.retrieve(customerId);
    const subscriptionData = SubscriptionService.convertStripeSubscription(
      userId,
      customer,
      subscription
    );

    // Save subscription data to Firestore using admin SDK
    await adminDb.collection('users').doc(userId).update({
      paymentMethodCollected: true,
      trialStartDate: trialStartDate,
      trialEndDate: trialEndDate,
      stripeCustomerId: subscriptionData.stripeCustomerId,
      subscriptionId: subscriptionData.subscriptionId,
      subscriptionStatus: subscriptionData.subscriptionStatus,
      plan: subscriptionData.plan,
      currentPeriodStart: subscriptionData.currentPeriodStart || null,
      currentPeriodEnd: subscriptionData.currentPeriodEnd || null,
      trialEnd: subscriptionData.trialEnd || null,
      cancelAtPeriodEnd: subscriptionData.cancelAtPeriodEnd || false,
      updatedAt: new Date(),
    });

    console.log('✅ Payment method collected, subscription created, and trial started for user:', userId, 'Plan:', plan);

    return NextResponse.json({
      success: true,
      trialEndDate: trialEndDate.toISOString(),
      subscriptionId: subscription.id,
      plan: plan,
    });
  } catch (error) {
    console.error('Error confirming payment method:', error);
    return NextResponse.json(
      { error: 'Failed to confirm payment method' },
      { status: 500 }
    );
  }
}

