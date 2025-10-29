import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';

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
    const { priceId, customerId, userEmail, userName, successUrl, cancelUrl, metadata, isBusiness } = await request.json();

    console.log('🔍 Checkout session request:', {
      priceId,
      customerId,
      userEmail,
      userName,
      hasMetadata: !!metadata
    });

    if (!priceId) {
      return NextResponse.json(
        { error: 'Price ID is required' },
        { status: 400 }
      );
    }

    // Check for existing active subscriptions to prevent duplicates
    if (customerId && !customerId.startsWith('cus_')) {
      console.log('🔍 Checking for existing subscriptions for user:', customerId);
      try {
        const existingSubscription = await SubscriptionService.getUserSubscription(customerId);
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus)) {
          console.log('⚠️ User already has an active subscription:', existingSubscription);
          return NextResponse.json(
            { 
              error: 'You already have an active subscription. Please manage your existing subscription instead of creating a new one.',
              existingSubscription: {
                plan: existingSubscription.plan,
                status: existingSubscription.subscriptionStatus,
                subscriptionId: existingSubscription.subscriptionId
              }
            },
            { status: 409 } // Conflict status code
          );
        }
      } catch (error) {
        console.error('❌ Error checking existing subscription:', error);
        // Continue with checkout creation if we can't check existing subscription
      }
    }

    let stripeCustomerId: string | null = null;
    console.log('🔍 Initial customerId (Firebase UID):', customerId);

    // Check if customerId is actually a Stripe customer ID (starts with 'cus_')
    if (customerId && customerId.startsWith('cus_')) {
      stripeCustomerId = customerId;
      try {
        // Verify the customer actually exists in Stripe
        const existingCustomer = await stripe.customers.retrieve(stripeCustomerId!);
        if (existingCustomer.deleted) {
          console.log('⚠️ Customer was deleted, will create new one:', stripeCustomerId);
          stripeCustomerId = null; // Force creation of new customer
        } else {
          console.log('✅ Found existing Stripe customer:', stripeCustomerId);
          // Update metadata to ensure Firebase UID is set
          try {
            await stripe.customers.update(stripeCustomerId!, {
              metadata: {
                firebase_uid: customerId,
                user_id: customerId,
                ...metadata
              }
            });
            console.log('✅ Updated existing customer metadata:', stripeCustomerId);
          } catch (updateError) {
            console.error('❌ Error updating customer metadata:', updateError);
          }
        }
      } catch {
        console.log('⚠️ Customer not found in Stripe, will create new one:', stripeCustomerId);
        stripeCustomerId = null; // Force creation of new customer
      }
    } else {
      console.log('🔍 customerId is Firebase UID, will search/create Stripe customer');
    }

    // If no Stripe customer ID yet, search by email or create new
    if (!stripeCustomerId) {
      try {
        // First, try to find existing customer by email to avoid duplicates
        if (userEmail) {
          const existingCustomers = await stripe.customers.list({
            email: userEmail,
            limit: 1
          });
          
          if (existingCustomers.data.length > 0) {
            const existingCustomer = existingCustomers.data[0];
            console.log('✅ Found existing customer by email:', existingCustomer.id);
            stripeCustomerId = existingCustomer.id;
            
            // Check for existing active subscriptions and cancel them
            try {
              const existingSubscriptions = await stripe.subscriptions.list({
                customer: stripeCustomerId,
                status: 'active',
                limit: 10
              });
              
              if (existingSubscriptions.data.length > 0) {
                console.log('⚠️ Found existing active subscriptions, canceling them:', existingSubscriptions.data.length);
                for (const subscription of existingSubscriptions.data) {
                  try {
                    await stripe.subscriptions.cancel(subscription.id);
                    console.log('✅ Canceled existing subscription:', subscription.id);
                  } catch (cancelError) {
                    console.error('❌ Error canceling subscription:', subscription.id, cancelError);
                  }
                }
              }
            } catch (subscriptionError) {
              console.error('❌ Error checking existing subscriptions:', subscriptionError);
            }
            
            // Update metadata to ensure Firebase UID is set
            try {
              await stripe.customers.update(stripeCustomerId!, {
                metadata: {
                  firebase_uid: customerId,
                  user_id: customerId,
                  is_business: isBusiness ? 'true' : 'false',
                  ...metadata
                }
              });
              console.log('✅ Updated existing customer metadata:', stripeCustomerId);
            } catch (updateError) {
              console.error('❌ Error updating customer metadata:', updateError);
            }
          }
        }
        
        // If still no customer found, create a new one
        if (!stripeCustomerId) {
          const customer = await stripe.customers.create({
            email: userEmail,
            name: userName,
            metadata: {
              firebase_uid: customerId, // Store Firebase UID for reference
              user_id: customerId, // Alternative key for compatibility
              is_business: isBusiness ? 'true' : 'false',
              ...metadata
            }
          });
          stripeCustomerId = customer.id;
          console.log('✅ Created new Stripe customer:', stripeCustomerId);
          console.log('🔍 Customer metadata:', customer.metadata);
        }
      } catch (customerError) {
        console.error('❌ Error creating Stripe customer:', customerError);
        return NextResponse.json(
          { error: 'Failed to create customer' },
          { status: 500 }
        );
      }
    }

    // Create checkout session
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      payment_method_types: ['card'],
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      customer: stripeCustomerId,
      customer_email: userEmail, // Pre-fill and lock email from signed-in user
      success_url: successUrl || `${process.env.NEXT_PUBLIC_APP_URL}/home?success=true`,
      cancel_url: cancelUrl || `${process.env.NEXT_PUBLIC_APP_URL}/#pricing?canceled=true`,
      metadata: {
        firebase_uid: customerId,
        is_business: isBusiness ? 'true' : 'false',
        ...metadata
      },
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      automatic_tax: {
        enabled: true, // Enable automatic tax calculation (requires Stripe Tax to be enabled in dashboard)
      },
      customer_update: {
        address: 'auto', // Allow customers to update their address
        name: 'auto', // Allow customers to update their name
      },
      tax_id_collection: {
        enabled: true, // Allow customers to enter their tax ID (VAT number for businesses)
      },
      payment_method_collection: 'if_required',
      subscription_data: {
        trial_period_days: 7, // 7-day free trial
        metadata: {
          firebase_uid: customerId,
          ...metadata
        },
      },
      consent_collection: {
        payment_method_reuse_agreement: {
          position: 'auto', // Show payment reuse consent if needed
        },
      },
      // Configure Link to not auto-expand optional fields
      custom_text: {
        submit: {
          message: 'Your payment is secure and encrypted',
        },
      },
    };

    console.log('🔍 Creating checkout session with params:', {
      mode: sessionParams.mode,
      customer: sessionParams.customer,
      priceId: sessionParams.line_items?.[0]?.price,
      success_url: sessionParams.success_url,
      cancel_url: sessionParams.cancel_url,
      metadata: sessionParams.metadata,
      subscription_metadata: sessionParams.subscription_data?.metadata,
    });

    const session = await stripe.checkout.sessions.create(sessionParams);
    console.log('✅ Checkout session created:', session.id);
    console.log('🔍 Session metadata:', session.metadata);
    console.log('🔍 Customer ID:', session.customer);
    console.log('🔍 Session URL:', session.url);
    return NextResponse.json({ 
      sessionId: session.id,
      url: session.url // Return the checkout URL for client-side redirect
    });
  } catch (error) {
    console.error('❌ Error creating checkout session:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to create checkout session' },
      { status: 500 }
    );
  }
} 