import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { adminAuth } from '@/lib/firebase-admin';
import { StripeCustomerService } from '@/services/stripe-customer-service';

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
    const userEmail = decodedToken.email;

    // Get workspaceId from request body
    const body = await request.json().catch(() => ({}));
    const { workspaceId } = body;

    if (!process.env.STRIPE_SECRET_KEY) {
      console.error('[SetupIntent] STRIPE_SECRET_KEY is not set');
      return NextResponse.json(
        { error: 'Stripe configuration missing' },
        { status: 500 }
      );
    }

    // Log the first few characters of the key for debugging (without exposing the full key)
    const keyPrefix = process.env.STRIPE_SECRET_KEY.substring(0, 12);
    console.log(`[SetupIntent] Using Stripe secret key: ${keyPrefix}...`);

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: '2025-07-30.basil',
    });

    // Get or create Stripe customer using centralized service
    // This prevents duplicates by checking Firestore first, then Stripe by email
    const customerId = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
      userId,
      userEmail: userEmail || '',
      metadata: {
        // Add any additional metadata here if needed
      }
    });

    // Create a SetupIntent for collecting payment method
    console.log(`[SetupIntent] Creating setup intent for customer: ${customerId}`);
    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
      payment_method_types: ['card'],
      metadata: {
        firebase_uid: userId,
        user_id: userId,
        ...(workspaceId && { workspace_id: workspaceId }),
      },
    });

    console.log(`[SetupIntent] Created setup intent: ${setupIntent.id}, status: ${setupIntent.status}`);
    console.log(`[SetupIntent] Client secret prefix: ${setupIntent.client_secret?.substring(0, 20)}...`);

    if (!setupIntent.client_secret) {
      console.error('[SetupIntent] Setup intent created but client_secret is missing!');
      return NextResponse.json(
        { error: 'Failed to create setup intent - no client secret' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      clientSecret: setupIntent.client_secret,
      customerId: customerId,
      setupIntentId: setupIntent.id,
    });
  } catch (error: unknown) {
    console.error('[SetupIntent] Error creating setup intent:', error);
    
    // Check if this is a Google Cloud authentication error
    const errorObj = error as { message?: string; details?: string };
    const errorMessage = errorObj?.message || '';
    const errorDetails = errorObj?.details || '';
    
    if (errorMessage.includes('Google Cloud authentication failed') ||
        errorMessage.includes('invalid_grant') ||
        errorMessage.includes('invalid_rapt') ||
        errorDetails.includes('invalid_grant') ||
        errorDetails.includes('reauth')) {
      // Return a clear error message about authentication
      return NextResponse.json(
        { 
          error: 'Authentication error: Google Cloud credentials are expired or invalid. Please refresh your credentials.',
          ...(process.env.NODE_ENV === 'development' && {
            details: {
              message: errorMessage || errorDetails,
              hint: 'Run: gcloud auth application-default login'
            }
          })
        },
        { status: 500 }
      );
    }
    
    // Type guard for Stripe errors
    const stripeError = error as { type?: string; code?: string; message?: string; statusCode?: number };
    
    console.error('[SetupIntent] Error details:', {
      type: stripeError?.type,
      code: stripeError?.code,
      message: stripeError?.message,
      statusCode: stripeError?.statusCode,
    });
    
    // Return more detailed error in development
    const finalErrorMessage = process.env.NODE_ENV === 'development' 
      ? stripeError?.message || errorMessage || 'Failed to create setup intent'
      : 'Failed to create setup intent';
    
    return NextResponse.json(
      { 
        error: finalErrorMessage,
        ...(process.env.NODE_ENV === 'development' && {
          details: {
            type: stripeError?.type,
            code: stripeError?.code,
            statusCode: stripeError?.statusCode,
          }
        })
      },
      { status: 500 }
    );
  }
}

