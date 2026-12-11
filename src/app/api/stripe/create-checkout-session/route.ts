import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';
import { getPlanFromPriceId } from '@/lib/stripe-price-ids';
import { StripeCustomerService } from '@/services/stripe-customer-service';
import { retryStripeCall } from '@/lib/stripe-retry';
import { SUBSCRIPTION_LIMITS } from '@/lib/stripe-config';
import { verifyAuthOrRespond } from '@/lib/api-auth';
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

    // Require email verification before allowing checkout
    // Skip for OAuth users (GitHub, Google, etc.) — their identity is verified by the provider
    const isOAuthUser = authResult.decodedToken.firebase?.sign_in_provider !== 'password';
    if (!authResult.decodedToken.email_verified && !isOAuthUser) {
      return NextResponse.json(
        { error: 'Email verification required before checkout' },
        { status: 403 }
      );
    }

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
    const { priceId, userEmail, userName, successUrl, cancelUrl, metadata, isBusiness } = await request.json();

    // Use authenticated user ID as customerId for security
    const customerId = authenticatedUserId;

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
          const targetPlan = getPlanFromPriceId(priceId);
          const currentPlan = existingSubscription.plan;
          const isTrialing = existingSubscription.subscriptionStatus === 'trialing';
          const isFreePlan = currentPlan === 'free';

          console.log('🔍 Current plan:', currentPlan, 'Target plan:', targetPlan, 'isTrialing:', isTrialing);

          if (isTrialing || isFreePlan) {
            // Trial/free users don't have a payment method on file.
            // Fall through to create a Checkout session to collect payment.
            console.log(`🔄 ${isFreePlan ? 'Free' : 'Trial'} user upgrading — creating checkout session to collect payment`);
          }

          if (!isTrialing && !isFreePlan) {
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
                { status: 409 }
              );
            }

            // If it's a different plan, redirect to Customer Portal for subscription changes
            if (targetPlan && targetPlan !== currentPlan) {
              console.log(`🔄 Plan change detected: ${currentPlan} → ${targetPlan}`);
              console.log(`   Redirecting to Customer Portal for subscription management`);

              return NextResponse.json(
                {
                  error: 'Please use the billing portal to upgrade or downgrade your subscription.',
                  redirectToPortal: true,
                  currentPlan: currentPlan,
                  targetPlan: targetPlan
                },
                { status: 400 }
              );
            }
          }
        }
      } catch (error) {
        // error-reporting: log-only — an advisory pre-check; checkout still
        // proceeds without it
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
                  // Backfill PostHog's join key onto customers created before it
                  // existed, so revenue attribution repairs itself on the next
                  // checkout instead of needing a migration. Only derivable when
                  // the customer already carries a Firebase UID: this branch has
                  // a Stripe customer id in hand, not a UID.
                  ...(customer.metadata?.firebase_uid && {
                    posthog_person_distinct_id: customer.metadata.firebase_uid,
                  }),
                  // Override with new metadata
                  is_business: isBusiness ? 'true' : 'false',
                  ...metadata
                }
              });
              console.log('✅ Updated existing customer metadata:', stripeCustomerId);
            }
          } catch (updateError) {
            // error-reporting: log-only — one rung of the documented retrieve →
            // search → create ladder
            console.error('❌ Error updating customer metadata:', updateError);
          }
        }
      } catch {
        // error-reporting: log-only — one rung of the documented retrieve →
        // search → create ladder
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
        // Reported: without a customer there is no checkout, so this is where a
        // signup stops being able to pay us.
        return serverErrorResponse(customerError, 'api.stripe.checkout_customer', {
          body: { error: 'Failed to get or create customer' },
          distinctId: authenticatedUserId,
        });
      }
    }

    // CRITICAL FIX: Also check Stripe directly for active subscriptions if we have a customer ID
    // This handles the case where user was wiped from Firestore but Stripe still has subscriptions
    if (stripeCustomerId) {
      try {
        // Wrap Stripe API call with retry logic for rate limits
        const stripeSubscriptions = await retryStripeCall(async () =>
          stripe.subscriptions.list({
            customer: stripeCustomerId,
            status: 'all',
            limit: SUBSCRIPTION_LIMITS.MAX_SUBSCRIPTIONS_PER_CUSTOMER
          })
        );
        
        // Only block checkout for active (paid) subscriptions, not trials
        // Trial subscriptions will be canceled in the checkout.session.completed webhook
        // after successful payment, so the user keeps trial access if they abandon checkout
        const activeSubscriptions = stripeSubscriptions.data.filter(
          sub => sub.status === 'active'
        );

        if (activeSubscriptions.length > 0) {
          const targetPlan = getPlanFromPriceId(priceId);
          const activeSub = activeSubscriptions[0];
          const activePriceId = activeSub.items?.data?.[0]?.price?.id;
          const activePlan = activePriceId ? getPlanFromPriceId(activePriceId) : null;

          // If they're trying to subscribe to the same plan, block it
          if (targetPlan && targetPlan === activePlan) {
            console.log('⚠️ User already has an active subscription in Stripe for the same plan:', activeSub.id);
            return NextResponse.json(
              {
                error: `You already have an active ${activePlan} subscription. Please manage your existing subscription instead of creating a new one.`,
                existingSubscription: {
                  plan: activePlan,
                  status: activeSub.status,
                  subscriptionId: activeSub.id
                }
              },
              { status: 409 }
            );
          }

          // If different plan, redirect to Customer Portal for subscription changes
          if (targetPlan && targetPlan !== activePlan) {
            console.log(`🔄 Found subscription with different plan: ${activePlan} → ${targetPlan}`);
            console.log(`   Redirecting to Customer Portal for subscription management`);

            return NextResponse.json(
              {
                error: 'Please use the billing portal to upgrade or downgrade your subscription.',
                redirectToPortal: true,
                currentPlan: activePlan,
                targetPlan: targetPlan
              },
              { status: 400 }
            );
          }
        }
      } catch (error) {
        // error-reporting: log-only — an advisory pre-check; checkout still
        // proceeds without it
        console.error('❌ Error checking Stripe subscriptions:', error);
        // Continue - don't block checkout creation if we can't check
      }
    }

    // No trial period — free plan is permanent, paid plans start billing immediately

    // Create checkout session
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      allowed_payment_method_types: ['card'],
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
      // Local currency outside the price's own, like every Checkout here (#3550).
      adaptive_pricing: { enabled: true },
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
      payment_method_collection: 'always',
      subscription_data: {
        // Pinned, because the API version this SDK targets flipped the
        // default. Subscriptions created under 2025-09-30.clover or newer
        // default to `flexible` billing mode, which computes prorations and
        // credits differently from `classic` — and every subscription already
        // live in prd is classic. Adopting flexible is a billing decision with
        // its own testing, not a side effect of a version bump, and a mixed
        // estate is the worst of the three options.
        billing_mode: { type: 'classic' },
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

    // Wrap Stripe API call with retry logic for rate limits
    const session = await retryStripeCall(async () =>
      stripe.checkout.sessions.create(sessionParams)
    );
    console.log('✅ Checkout session created:', session.id);
    console.log('🔍 Session metadata:', session.metadata);
    console.log('🔍 Customer ID:', session.customer);
    console.log('🔍 Session URL:', session.url);
    return NextResponse.json({ 
      sessionId: session.id,
      url: session.url // Return the checkout URL for client-side redirect
    });
  } catch (error) {
    // Reported: this is the last step before a user can pay us, and a failure
    // here is invisible to everything except the user staring at a dead button.
    // No distinctId: `authenticatedUserId` is scoped inside the try above.
    return serverErrorResponse(error, 'api.stripe.create_checkout_session', {
      body: {
        error: error instanceof Error ? error.message : 'Failed to create checkout session',
      },
    });
  }
} 