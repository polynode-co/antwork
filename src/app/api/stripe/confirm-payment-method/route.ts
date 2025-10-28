import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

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
    
    // Get the setupIntentId from request body
    const body = await request.json();
    const { setupIntentId } = body;
    
    console.log('🔍 Confirming payment for user:', userId, 'SetupIntent:', setupIntentId);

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

    // Calculate trial dates (7 days from now)
    const trialStartDate = new Date();
    const trialEndDate = new Date();
    trialEndDate.setDate(trialEndDate.getDate() + 7);

    // Update user profile with payment method collected and trial dates
    await adminDb.collection('users').doc(userId).update({
      paymentMethodCollected: true,
      trialStartDate: trialStartDate,
      trialEndDate: trialEndDate,
      plan: 'free', // Start with free plan during trial
      subscriptionStatus: 'trialing',
      updatedAt: new Date(),
    });

    console.log('✅ Payment method collected and trial started for user:', userId);

    return NextResponse.json({
      success: true,
      trialEndDate: trialEndDate.toISOString(),
    });
  } catch (error) {
    console.error('Error confirming payment method:', error);
    return NextResponse.json(
      { error: 'Failed to confirm payment method' },
      { status: 500 }
    );
  }
}

