import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import Stripe from 'stripe';
import { getPortalConfigId } from '@/lib/stripe-portal-config-ids';
import { retryStripeCall } from '@/lib/stripe-retry';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';

export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  try {
    // Verify authentication
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    // Initialize Stripe only when the route is called
    const secretKey = stripeSecretKey();
    if (!secretKey) {
      return NextResponse.json(
        { error: 'Stripe configuration missing' },
        { status: 500 }
      );
    }

    const stripe = new Stripe(secretKey, {
      apiVersion: '2026-11-18.endive',
    });
    const { returnUrl, flow } = (await request.json()) as { returnUrl?: string; flow?: string };

    // Get the user's Stripe customer ID from Firestore
    const adminDb = getAdminDb();
    const userDoc = await adminDb.collection('users').doc(authenticatedUserId).get();
    const userData = userDoc.data();
    const customerId = userData?.stripeCustomerId;

    if (!customerId) {
      return NextResponse.json(
        { error: 'No billing account found. Please subscribe first.' },
        { status: 400 }
      );
    }

    // Get the portal configuration (single config for all users)
    const portalConfigId = getPortalConfigId();

    // Create customer portal session
    const sessionParams: Stripe.BillingPortal.SessionCreateParams = {
      customer: customerId,
      return_url: returnUrl || `${process.env.APP_URL}/billing`,
      // The past-due banner's button (`PastDueBanner`): straight to the card
      // form rather than the portal's home, so fixing it is one step.
      ...(flow === 'payment_method_update' ? { flow_data: { type: 'payment_method_update' as const } } : {}),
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
    return serverErrorResponse(error, 'api.stripe.create_customer_portal', {
      body: { error: 'Failed to create customer portal session' },
    });
  }
} 