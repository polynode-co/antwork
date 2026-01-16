import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';
import { getPlanFromPriceId } from '@/lib/stripe-price-ids';
import { StripeCustomerService } from '@/services/stripe-customer-service';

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

    // Check for existing active subscriptions - handle upgrades/downgrades properly
    if (customerId && !customerId.startsWith('cus_')) {
      console.log('🔍 Checking for existing subscriptions for user:', customerId);
      try {
        const existingSubscription = await SubscriptionService.getUserSubscription(customerId);
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus)) {
          // Get the plan they're trying to subscribe to
          const targetPlan = getPlanFromPriceId(priceId);
          const currentPlan = existingSubscription.plan;
          
          console.log('🔍 Current plan:', currentPlan, 'Target plan:', targetPlan);
          
          // If they're trying to subscribe to the same plan, block it
          if (targetPlan && targetPlan === currentPlan) {
            console.log('⚠️ User already has an active subscription for the same plan:', existingSubscription);
            return NextResponse.json(
              { 
                error: `You already have an active ${currentPlan} subscription. Please manage your existing subscription instead of creating a new one.`,
                existingSubscription: {
                  plan: existingSubscription.plan,
                  status: existingSubscription.subscriptionStatus,
                  subscriptionId: existingSubscription.subscriptionId
                }
              },
              { status: 409 } // Conflict status code
            );
          }
          
          // If it's a different plan, this is an upgrade/downgrade
          // Instead of creating a new subscription, UPDATE the existing one
          if (targetPlan && targetPlan !== currentPlan && existingSubscription.subscriptionId) {
            console.log(`🔄 Upgrade/downgrade detected: ${currentPlan} → ${targetPlan}`);
            console.log(`   Updating existing subscription: ${existingSubscription.subscriptionId}`);
            
            try {
              // Update the existing subscription with the new price
              const updatedSubscription = await stripe.subscriptions.update(
                existingSubscription.subscriptionId,
                {
                  items: [{
                    id: (await stripe.subscriptions.retrieve(existingSubscription.subscriptionId)).items.data[0].id,
                    price: priceId,
                  }],
                  proration_behavior: 'always_invoice', // Always prorate and create an invoice
                  metadata: {
                    firebase_uid: customerId,
                    is_business: isBusiness ? 'true' : 'false',
                    ...metadata
                  },
                }
              );
              
              console.log('✅ Subscription updated successfully:', updatedSubscription.id);
              
              // Update Firestore with the new plan
              await SubscriptionService.updateSubscriptionStatus(
                customerId,
                updatedSubscription.status as 'active' | 'trialing',
                {
                  plan: targetPlan,
                  subscriptionId: updatedSubscription.id,
                  stripeCustomerId: updatedSubscription.customer as string,
                }
              );
              
              // Return success with redirect to success page (no checkout needed)
              return NextResponse.json({
                success: true,
                message: `Successfully upgraded to ${targetPlan} plan`,
                subscriptionId: updatedSubscription.id,
                redirectUrl: successUrl || `${process.env.APP_URL}/home?success=subscription_upgraded`
              });
            } catch (updateError) {
              console.error('❌ Error updating subscription:', updateError);
              return NextResponse.json(
                { error: 'Failed to update subscription. Please try again or contact support.' },
                { status: 500 }
              );
            }
          }
        }
      } catch (error) {
        console.error('❌ Error checking existing subscription:', error);
        // Continue with checkout creation if we can't check existing subscription
      }
    }

    let stripeCustomerId: string | null = null;
    console.log('🔍 Initial customerId:', customerId);

    // Check if customerId is actually a Stripe customer ID (starts with 'cus_')
    if (customerId && customerId.startsWith('cus_')) {
      // If a Stripe customer ID was provided, verify it exists and is not deleted
      try {
        const existingCustomer = await stripe.customers.retrieve(customerId);
        if (existingCustomer.deleted) {
          console.log('⚠️ Customer was deleted, will search/create new one:', customerId);
          // Fall through to use centralized service with Firebase UID if available
        } else {
          stripeCustomerId = customerId;
          console.log('✅ Using provided Stripe customer ID:', stripeCustomerId);
          
          // Update metadata, preserving existing firebase_uid if present
          try {
            const customer = existingCustomer as Stripe.Customer;
            if (stripeCustomerId) {
              await stripe.customers.update(stripeCustomerId, {
                metadata: {
                  // Preserve existing firebase_uid and user_id if they exist
                  ...(customer.metadata?.firebase_uid && { firebase_uid: customer.metadata.firebase_uid }),
                  ...(customer.metadata?.user_id && { user_id: customer.metadata.user_id }),
                  // Preserve other existing metadata
                  ...customer.metadata,
                  // Override with new metadata
                  is_business: isBusiness ? 'true' : 'false',
                  ...metadata
                }
              });
              console.log('✅ Updated existing customer metadata:', stripeCustomerId);
            }
          } catch (updateError) {
            console.error('❌ Error updating customer metadata:', updateError);
          }
        }
      } catch {
        console.log('⚠️ Customer not found in Stripe, will search/create new one:', customerId);
        // Fall through to use centralized service
      }
    }

    // If no valid Stripe customer ID yet, use centralized service to get or create one
    // This handles: Firebase UID lookup, email search, and creation with idempotency
    if (!stripeCustomerId && customerId && userEmail) {
      try {
        // Use centralized service to get or create customer
        // customerId here is the Firebase UID
        stripeCustomerId = await StripeCustomerService.getOrCreateStripeCustomer(stripe, {
          userId: customerId,
          userEmail,
          userName,
          metadata: {
            is_business: isBusiness ? 'true' : 'false',
            ...metadata
          }
        });
        console.log('✅ Retrieved/created Stripe customer via centralized service:', stripeCustomerId);
      } catch (customerError) {
        console.error('❌ Error getting/creating Stripe customer:', customerError);
        return NextResponse.json(
          { error: 'Failed to get or create customer' },
          { status: 500 }
        );
      }
    }

    // Check if this is a new customer (no previous subscriptions) to determine if trial should apply
    // Trial should only apply on first subscription, not on upgrades
    let hasPreviousSubscription = false;
    if (stripeCustomerId) {
      try {
        // Check for any subscriptions (past or present) for this customer
        // This includes canceled, incomplete, and past_due subscriptions
        const allSubscriptions = await stripe.subscriptions.list({
          customer: stripeCustomerId,
          limit: 10,
          status: 'all' // Include all statuses: active, past_due, canceled, incomplete, trialing, etc.
        });
        
        hasPreviousSubscription = allSubscriptions.data.length > 0;
        
        if (hasPreviousSubscription) {
          console.log('🔍 Customer has previous subscription history, skipping trial period');
        } else {
          console.log('✅ New customer - no previous subscriptions, will apply 7-day trial');
        }
      } catch (error) {
        console.error('❌ Error checking subscription history:', error);
        // If we can't check, assume they might have history to be safe (no trial)
        hasPreviousSubscription = true;
      }
    } else {
      // No customer ID means this is likely a brand new customer - apply trial
      console.log('✅ No Stripe customer ID - new customer, will apply 7-day trial');
      hasPreviousSubscription = false;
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
      // Only set customer_email if we don't have a customer ID
      // Stripe doesn't allow both customer and customer_email
      ...(stripeCustomerId ? { customer: stripeCustomerId } : { customer_email: userEmail }),
      success_url: successUrl || `${process.env.APP_URL}/home?success=subscription_upgraded`,
      cancel_url: cancelUrl || `${process.env.APP_URL}/#pricing?canceled=true`,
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
        // Only apply trial for new customers (no previous subscription history)
        ...(hasPreviousSubscription ? {} : { trial_period_days: 7 }),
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