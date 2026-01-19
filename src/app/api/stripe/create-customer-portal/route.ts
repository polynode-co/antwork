import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getPortalConfigId } from '@/lib/stripe-portal-config-ids';
import { retryStripeCall } from '@/lib/stripe-retry';

export async function POST(request: NextRequest) {
  try {
    // Initialize Stripe only when the route is called
    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: 'Stripe configuration missing' },
        { status: 500 }
      );
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });
    const { customerId, returnUrl } = await request.json();

    if (!customerId) {
      return NextResponse.json(
        { error: 'Customer ID is required' },
        { status: 400 }
      );
    }

    // Get the portal configuration (single config for all users)
    const portalConfigId = getPortalConfigId();

    // Create customer portal session
    const sessionParams: Stripe.BillingPortal.SessionCreateParams = {
      customer: customerId,
      return_url: returnUrl || `${process.env.APP_URL}/billing`,
    };

    // Only add configuration if we have one (otherwise use Stripe's default)
    if (portalConfigId) {
      sessionParams.configuration = portalConfigId;
      console.log(`✅ Using portal configuration: ${portalConfigId}`);
    } else {
      console.log('⚠️ No portal configuration found, using Stripe default');
    }

    const session = await retryStripeCall(async () =>
      stripe.billingPortal.sessions.create(sessionParams)
    );

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Error creating customer portal session:', error);
    return NextResponse.json(
      { error: 'Failed to create customer portal session' },
      { status: 500 }
    );
  }
} 