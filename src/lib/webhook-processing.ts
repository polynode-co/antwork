/**
 * Webhook Processing Utilities
 * 
 * Shared webhook processing logic for Stripe webhook events.
 */

import Stripe from 'stripe';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { initializeWorkspaceSetup } from '@/lib/workspace-setup';
import { SUBSCRIPTION_LIMITS } from './stripe-config';
import { getPlanFromProductId } from '@/lib/stripe-price-ids';

/**
 * Process a webhook event
 */
export async function processWebhookEvent(event: Stripe.Event, stripe: Stripe): Promise<void> {
  const eventTimestamp = new Date(event.created * 1000).toISOString();
  console.log(`[Webhook] ⏰ Processing event: ${event.type} (ID: ${event.id}, Created: ${eventTimestamp})`);
  
  switch (event.type) {
    case 'customer.subscription.created':
      const subscriptionCreated = event.data.object as Stripe.Subscription;
      await handleSubscriptionCreated(stripe, subscriptionCreated);
      break;

    case 'customer.subscription.updated':
      const subscriptionUpdated = event.data.object as Stripe.Subscription;
      await handleSubscriptionUpdated(stripe, subscriptionUpdated);
      break;

    case 'customer.subscription.deleted':
      const subscriptionDeleted = event.data.object as Stripe.Subscription;
      await handleSubscriptionDeleted(stripe, subscriptionDeleted);
      break;

    case 'customer.deleted':
      const customerDeleted = event.data.object as Stripe.Customer;
      await handleCustomerDeleted(customerDeleted);
      break;

    case 'invoice.payment_succeeded':
      const paymentSucceeded = event.data.object as Stripe.Invoice;
      await handlePaymentSucceeded(stripe, paymentSucceeded);
      break;

    case 'invoice.payment_failed':
      const paymentFailed = event.data.object as Stripe.Invoice;
      await handlePaymentFailed(stripe, paymentFailed);
      break;

    case 'invoice.upcoming':
      const invoiceUpcoming = event.data.object as Stripe.Invoice;
      await handleInvoiceUpcoming(stripe, invoiceUpcoming);
      break;

    case 'invoice.created':
      const invoiceCreated = event.data.object as Stripe.Invoice;
      await handleInvoiceCreated(stripe, invoiceCreated);
      break;

    case 'checkout.session.completed':
      const checkoutCompleted = event.data.object as Stripe.Checkout.Session;
      await handleCheckoutCompleted(stripe, checkoutCompleted);
      break;

    default:
      console.log(`[Webhook] ℹ️ Unhandled event type: ${event.type} (ID: ${event.id})`);
  }
  
  console.log(`[Webhook] ✅ Finished processing event: ${event.type} (ID: ${event.id})`);
}

// Helper functions to handle subscription events
async function handleSubscriptionCreated(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    console.log(`[Webhook] 🎯 Processing customer.subscription.created for ${subscription.id}`);
    
    let customer: Stripe.Customer;
    let userId = null;
    
    try {
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      if (customerResponse.deleted) {
        return;
      }
      customer = customerResponse as Stripe.Customer;
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    } catch {
      return;
    }
    
    // CRITICAL FIX: Check Stripe directly for active subscriptions on this customer
    // This handles the case where user was wiped from Firestore but Stripe still has subscriptions
    try {
      console.log(`[Webhook] 🔍 Checking Stripe for other active subscriptions (current: ${subscription.id})`);
      const existingStripeSubscriptions = await stripe.subscriptions.list({
        customer: customer.id,
        status: 'all', // Check all statuses
        limit: SUBSCRIPTION_LIMITS.MAX_SUBSCRIPTIONS_PER_CUSTOMER
      });
      
      console.log(`[Webhook] 📋 Found ${existingStripeSubscriptions.data.length} total subscription(s) in Stripe for customer ${customer.id}`);
      existingStripeSubscriptions.data.forEach(sub => {
        console.log(`[Webhook]    - ${sub.id} (${sub.status}) ${sub.id === subscription.id ? '← CURRENT' : ''}`);
      });
      
      // Find active/trialing subscriptions that are NOT the current one
      const otherActiveSubscriptions = existingStripeSubscriptions.data.filter(
        sub => sub.id !== subscription.id && 
               ['active', 'trialing'].includes(sub.status)
      );
      
      if (otherActiveSubscriptions.length > 0) {
        console.log(`⚠️ Found ${otherActiveSubscriptions.length} OTHER active subscription(s) for customer ${customer.id}:`);
        
        // Check if these are genuine duplicates or race condition artifacts
        const currentSubCreatedAt = subscription.created * 1000;
        const recentDuplicates = otherActiveSubscriptions.filter(sub => {
          const timeDiffSeconds = Math.abs(currentSubCreatedAt - (sub.created * 1000)) / 1000;
          console.log(`   - ${sub.id} (${sub.status}, created ${timeDiffSeconds.toFixed(1)}s ${timeDiffSeconds > 0 ? 'before' : 'after'} current)`);
          return timeDiffSeconds < 10; // Consider it a race condition if within 10 seconds
        });
        
        if (recentDuplicates.length === otherActiveSubscriptions.length) {
          // All "duplicates" were created within 10 seconds - likely race condition from parallel webhooks
          console.log(`[Webhook] ⚠️ All other subscriptions created within 10 seconds - likely race condition from parallel webhook processing`);
          console.log(`[Webhook] NOT cancelling any subscriptions - this appears to be from multiple webhook endpoints processing the same events`);
          console.log(`[Webhook] ℹ️ Recommendation: Disable unused webhook endpoints in Stripe dashboard (keep only one active)`);
        } else {
          // Some subscriptions are genuinely old - cancel them
          const genuineDuplicates = otherActiveSubscriptions.filter(sub => {
            const timeDiffSeconds = Math.abs(currentSubCreatedAt - (sub.created * 1000)) / 1000;
            return timeDiffSeconds >= 10;
          });
          
          console.log(`⚠️ ⚠️ ⚠️ Found ${genuineDuplicates.length} GENUINE duplicate subscription(s) - WILL CANCEL THEM:`);
          
          for (const oldSub of genuineDuplicates) {
            try {
              console.log(`🔄 Canceling old subscription: ${oldSub.id}`);
              await stripe.subscriptions.cancel(oldSub.id);
              console.log(`✅ Canceled old subscription: ${oldSub.id}`);
            } catch (cancelError) {
              console.error(`❌ Error canceling subscription ${oldSub.id}:`, cancelError);
            }
          }
        }
      } else {
        console.log(`[Webhook] ✅ No other active subscriptions found for customer ${customer.id}`);
      }
    } catch (stripeCheckError) {
      console.error('❌ Error checking Stripe for existing subscriptions:', stripeCheckError);
      // Continue - don't block subscription creation if we can't check
    }
    
    if (userId) {
      // Check if user already has an active subscription in Firestore
      try {
        console.log(`[Webhook] 🔍 Checking Firestore for existing subscription for user ${userId}`);
        const existingSubscription = await SubscriptionService.getUserSubscription(userId);
        
        if (existingSubscription) {
          console.log(`[Webhook] 📋 Found existing subscription in Firestore: ${existingSubscription.subscriptionId} (${existingSubscription.subscriptionStatus})`);
        } else {
          console.log(`[Webhook] ✅ No existing subscription found in Firestore for user ${userId}`);
        }
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus)) {
          if (existingSubscription.subscriptionId !== subscription.id) {
            // If the existing subscription is trialing and the new one is active,
            // this is a legitimate trial-to-paid conversion — NOT a duplicate
            const isTrialToPaid = existingSubscription.subscriptionStatus === 'trialing' && subscription.status === 'active';

            if (isTrialToPaid) {
              console.log(`[Webhook] ✅ Trial-to-paid conversion: replacing trial ${existingSubscription.subscriptionId} with paid ${subscription.id}`);
              // Continue to save the new paid subscription
            } else {
              // CRITICAL: Check if this is a race condition from parallel webhook processing
              // If the subscriptions were created within 10 seconds of each other, this is likely
              // a race condition from multiple webhook endpoints, NOT a genuine duplicate
              // Use currentPeriodStart as a proxy for creation time, or default to 0
              const existingSubCreatedAt = existingSubscription.currentPeriodStart?.getTime() || 0;
              const newSubCreatedAt = subscription.created * 1000; // Stripe timestamps are in seconds
              const timeDiffSeconds = Math.abs(newSubCreatedAt - existingSubCreatedAt) / 1000;

              console.log(`⚠️ POTENTIAL DUPLICATE DETECTED!`);
              console.log(`[Webhook] Existing sub: ${existingSubscription.subscriptionId} (${existingSubscription.subscriptionStatus})`);
              console.log(`[Webhook] New sub: ${subscription.id} (${subscription.status})`);
              console.log(`[Webhook] Time difference: ${timeDiffSeconds.toFixed(1)} seconds`);

              if (timeDiffSeconds < 10) {
                // Race condition - both webhooks processed same subscription creation
                // This happens when multiple webhook endpoints are active (e.g., local + deployed dev)
                // DO NOT CANCEL - just log and skip
                console.log(`[Webhook] ⚠️ Race condition detected (${timeDiffSeconds.toFixed(1)}s difference) - likely from parallel webhook processing`);
                console.log(`[Webhook] NOT cancelling subscription ${subscription.id} - will update existing record instead`);
                console.log(`[Webhook] ℹ️ If you have multiple webhook endpoints (local + deployed), disable unused ones in Stripe dashboard`);

                // Update to use the newer subscription ID if this one is more recent
                if (newSubCreatedAt > existingSubCreatedAt) {
                  console.log(`[Webhook] New subscription is more recent - updating Firestore to use ${subscription.id}`);
                  // Continue to save this subscription (don't return early)
                } else {
                  console.log(`[Webhook] Existing subscription is more recent - keeping ${existingSubscription.subscriptionId}`);
                  return; // Don't overwrite with older subscription
                }
              } else {
                // Genuine duplicate - user somehow created two subscriptions with significant time gap
                // This is the real duplicate case we want to prevent
                console.log(`⚠️ ⚠️ ⚠️ GENUINE DUPLICATE DETECTED! Canceling new subscription: ${subscription.id} (existing: ${existingSubscription.subscriptionId})`);

                try {
                  await stripe.subscriptions.cancel(subscription.id);
                  console.log(`✅ Successfully canceled duplicate subscription: ${subscription.id}`);
                } catch (cancelError) {
                  console.error('❌ Error canceling duplicate subscription:', cancelError);
                }

                return; // Don't save the duplicate subscription
              }
            }
          } else {
            // Same subscription - already saved, just update it
            console.log(`[Webhook] ✓ Subscription ${subscription.id} already exists in Firestore (same ID), updating...`);
          }
        }
      } catch (checkError) {
        console.error('❌ Error checking existing subscription:', checkError);
        // Continue with creating the subscription if we can't check existing ones
      }
      
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );
      
      await SubscriptionService.saveSubscription(userId, subscriptionData);
      console.log(`[Webhook] ✅ Saved subscription ${subscription.id} for user ${userId}`);
    } else {
      // FIX: Log warning when userId is missing - this indicates a metadata configuration issue
      console.error(`❌ [Webhook] CRITICAL: No userId found in customer metadata for customer ${customer.id}`);
      console.error(`❌ [Webhook] Customer metadata:`, customer.metadata);
      console.error(`❌ [Webhook] Subscription ${subscription.id} will NOT be saved to Firestore!`);
      console.error(`❌ [Webhook] To fix: Ensure firebase_uid or user_id is set in Stripe customer metadata`);

      // For testing purposes, you might want to create a test user
      // In production, this should never happen if metadata is set correctly
      if (process.env.NODE_ENV === 'development') {
        const testUserId = 'test_user_' + Date.now();
        const subscriptionData = SubscriptionService.convertStripeSubscription(
          testUserId,
          customer,
          subscription
        );

        await SubscriptionService.saveSubscription(testUserId, subscriptionData);
      }
    }
  } catch (error) {
    console.error('❌ Error handling subscription created:', error);
  }
}

async function handleSubscriptionUpdated(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    let customer: Stripe.Customer;

    try {
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      if (customerResponse.deleted) {
        return;
      }
      customer = customerResponse as Stripe.Customer;
    } catch {
      return;
    }

    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;

    if (userId) {
      // Get previous subscription data first - we may need it for fallback plan
      const previousSubscription = await SubscriptionService.getUserSubscription(userId);

      // Note: In basil API (2025+), current_period_start/end are not available on subscriptions
      // AI credits reset is handled by invoice.payment_succeeded with billing_reason='subscription_cycle'

      // Get the price ID to determine the plan
      const priceId = subscription.items?.data?.[0]?.price?.id;
      let plan: UserSubscription['plan'] | undefined;

      if (!priceId) {
        // No price ID in webhook - keep existing plan from Firestore
        console.warn(`⚠️ [Webhook] No price ID found in subscription update ${subscription.id}, keeping existing plan`);
        plan = previousSubscription?.plan;
      } else {
        // Try to map the price ID to a plan
        const mappedPlan = SubscriptionService.mapStripePriceToPlan(priceId);

        if (mappedPlan) {
          plan = mappedPlan;
        } else {
          // Fallback: try to resolve plan by product ID (handles old/migrated price IDs)
          const productId = typeof subscription.items?.data?.[0]?.price?.product === 'string'
            ? subscription.items.data[0].price.product
            : (subscription.items?.data?.[0]?.price?.product as Stripe.Product)?.id;

          if (productId) {
            const productPlan = getPlanFromProductId(productId);
            if (productPlan) {
              console.warn(`⚠️ [Webhook] Resolved plan '${productPlan}' via product ID ${productId} (price ID ${priceId} not in config)`);
              plan = productPlan;
            }
          }

          if (!plan) {
            // Still unknown - keep existing plan instead of downgrading
            console.warn(`⚠️ [Webhook] Unknown price ID ${priceId} in subscription update ${subscription.id}`);
            console.warn(`⚠️ [Webhook] Keeping existing plan '${previousSubscription?.plan}' instead of downgrading`);
            plan = previousSubscription?.plan;
          }
        }
      }
      
      // Track when subscription becomes past_due for grace period enforcement
      const isPastDue = subscription.status === 'past_due';
      const wasPastDue = previousSubscription?.subscriptionStatus === 'past_due';

      // If status changed to past_due, record the timestamp
      let pastDueSinceTimestamp: Date | undefined;
      if (isPastDue && !wasPastDue) {
        pastDueSinceTimestamp = new Date();
        console.log(`⚠️ [Webhook] Subscription became past_due for user ${userId}, starting grace period`);
      } else if (!isPastDue && wasPastDue) {
        // Status changed from past_due to something else - clear the timestamp
        pastDueSinceTimestamp = null as unknown as undefined;
        console.log(`✅ [Webhook] Subscription recovered from past_due for user ${userId}`);
      }

      // Note: In basil API (2025+), current_period_start/end are not available on subscriptions
      // Period data is no longer stored - AI credits reset is handled by invoice.payment_succeeded

      await SubscriptionService.updateSubscriptionStatus(
        userId,
        subscription.status as UserSubscription['subscriptionStatus'],
        {
          plan,
          subscriptionId: subscription.id,
          stripeCustomerId: customer.id,
          subscriptionPastDueSince: pastDueSinceTimestamp,
        } as Partial<UserSubscription> & { subscriptionPastDueSince?: Date | null }
      );
      
      // Check if plan changed or trial status changed
      const previousPlan = previousSubscription?.plan;
      const previousTrialing = previousSubscription?.subscriptionStatus === 'trialing';
      const isTrialing = subscription.status === 'trialing';
      const trialEnded = previousTrialing && !isTrialing && subscription.status === 'active';

      if (plan && (previousPlan !== plan || previousTrialing !== isTrialing || trialEnded)) {
        // Reset AI credits when trial ends - trial usage doesn't count against paid subscription
        if (trialEnded) {
          console.log(`🔄 [Webhook] Trial ended for user ${userId}, resetting AI credits`);
          await SubscriptionService.resetAICredits(userId);
          console.log(`✅ [Webhook] AI credits reset for user ${userId} (trial → active)`);
        }
      }

      // Note: Billing cycle credit reset is handled by invoice.payment_succeeded
      // with billing_reason='subscription_cycle' (basil API 2025+)
    } else {
      // FIX: Log warning when userId is missing
      console.warn(`⚠️ [Webhook] No userId found in customer metadata for subscription update ${subscription.id}`);
      console.warn(`⚠️ [Webhook] Customer ${customer.id} metadata:`, customer.metadata);
    }
  } catch (error) {
    console.error('❌ Error handling subscription updated:', error);
  }
}

async function handleSubscriptionDeleted(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    console.log(`[Webhook] 🚨 Processing customer.subscription.deleted for ${subscription.id}`);
    console.log(`[Webhook] 🚨 Subscription status: ${subscription.status}`);
    console.log(`[Webhook] 🚨 Subscription cancel_at_period_end: ${subscription.cancel_at_period_end}`);
    console.log(`[Webhook] 🚨 Subscription canceled_at: ${subscription.canceled_at ? new Date(subscription.canceled_at * 1000).toISOString() : 'null'}`);

    // Try to retrieve the customer, but handle the case where it might be deleted
    let customer: Stripe.Customer | null = null;
    let userId = null;

    try {
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      if (customerResponse.deleted) {
        console.log(`[Webhook] ⚠️ Customer ${subscription.customer} was deleted, skipping subscription deletion handling`);
        return;
      }
      customer = customerResponse as Stripe.Customer;
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
      console.log(`[Webhook] 🚨 User ID from customer metadata: ${userId}`);
    } catch (retrieveError) {
      console.log(`[Webhook] ⚠️ Could not retrieve customer ${subscription.customer}:`, retrieveError);
      return;
    }

    if (userId) {
      // FIX: Check if the deleted subscription is the one currently tracked in Firestore
      // This prevents incorrectly setting status to "canceled" when an OLD subscription is deleted
      // while the user has a newer active subscription (e.g., after plan upgrade)
      const existingSubscription = await SubscriptionService.getUserSubscription(userId);

      if (existingSubscription?.subscriptionId === subscription.id) {
        // The deleted subscription IS the one we're tracking - check for other active subscriptions
        console.log(`[Webhook] 🔍 Deleted subscription ${subscription.id} matches Firestore record, checking for other active subscriptions...`);

        try {
          const activeSubscriptions = await stripe.subscriptions.list({
            customer: subscription.customer as string,
            status: 'active',
            limit: 1
          });

          if (activeSubscriptions.data.length > 0) {
            // User has another active subscription - update Firestore with that one
            const activeSubscription = activeSubscriptions.data[0];
            console.log(`[Webhook] ✅ Found another active subscription: ${activeSubscription.id}, updating Firestore...`);

            const subscriptionData = SubscriptionService.convertStripeSubscription(
              userId,
              customer!,
              activeSubscription
            );
            await SubscriptionService.saveSubscription(userId, subscriptionData);
            console.log(`[Webhook] ✅ Updated Firestore with active subscription ${activeSubscription.id}`);
          } else {
            // No other active subscriptions - set to canceled
            console.log(`[Webhook] 💾 No other active subscriptions found, updating status to 'canceled' for user ${userId}`);
            await SubscriptionService.updateSubscriptionStatus(userId, 'canceled');
            console.log(`[Webhook] ✅ Updated subscription status to 'canceled' in Firestore`);
          }
        } catch (checkError) {
          console.error(`[Webhook] ❌ Error checking for other active subscriptions:`, checkError);
          // Fall back to setting status to canceled
          await SubscriptionService.updateSubscriptionStatus(userId, 'canceled');
        }
      } else if (existingSubscription) {
        // The deleted subscription is NOT the one in Firestore (e.g., old subscription after plan upgrade)
        console.log(`[Webhook] ℹ️ Deleted subscription ${subscription.id} does NOT match Firestore record (${existingSubscription.subscriptionId})`);
        console.log(`[Webhook] ℹ️ This is likely an old subscription being deleted after plan upgrade - no Firestore update needed`);

        // Verify the existing subscription is still valid in Stripe
        try {
          const existingStripeSubscription = await stripe.subscriptions.retrieve(existingSubscription.subscriptionId);
          if (['active', 'trialing'].includes(existingStripeSubscription.status)) {
            console.log(`[Webhook] ✅ Existing subscription ${existingSubscription.subscriptionId} is still ${existingStripeSubscription.status} in Stripe`);
          } else {
            console.log(`[Webhook] ⚠️ Existing subscription ${existingSubscription.subscriptionId} is ${existingStripeSubscription.status} in Stripe, updating Firestore...`);
            await SubscriptionService.updateSubscriptionStatus(
              userId,
              existingStripeSubscription.status as UserSubscription['subscriptionStatus']
            );
          }
        } catch (verifyError) {
          console.log(`[Webhook] ⚠️ Could not verify existing subscription ${existingSubscription.subscriptionId}:`, verifyError);
        }
      } else {
        // No subscription in Firestore - nothing to do
        console.log(`[Webhook] ℹ️ No subscription found in Firestore for user ${userId}, nothing to update`);
      }
    } else {
      console.log(`[Webhook] ⚠️ No userId found in customer metadata, skipping Firestore update`);
    }
  } catch (error) {
    console.error('❌ Error handling subscription deleted:', error);
  }
}

async function handleCustomerDeleted(customer: Stripe.Customer) {
  try {
    // Get Firebase UID from customer metadata
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    
    if (userId) {
      // Clear all subscription data and set user to free tier
      await SubscriptionService.clearSubscriptionData(userId);
    }
  } catch (error) {
    console.error('❌ Error handling customer deleted:', error);
  }
}

async function handleCheckoutCompleted(stripe: Stripe, checkoutSession: Stripe.Checkout.Session) {
  try {
    console.log('[Webhook] 🎯 Processing checkout.session.completed');

    // Get Firebase UID from checkout session metadata
    const userId = checkoutSession.metadata?.firebase_uid || checkoutSession.metadata?.user_id;

    if (!userId) {
      console.log('[Webhook] ⚠️ No userId in checkout session metadata, skipping');
      return;
    }

    console.log(`[Webhook] 👤 Processing checkout for user: ${userId}`);

    // Get the subscription from the checkout session
    if (checkoutSession.subscription) {
      const subscriptionId = checkoutSession.subscription as string;
      console.log(`[Webhook] 📋 Subscription ID from checkout: ${subscriptionId}`);

      const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
        expand: ['items.data.price']
      });
      const customerId = subscription.customer as string;
      const customer = await stripe.customers.retrieve(customerId);

      console.log(`[Webhook] ✅ Retrieved subscription details: ${subscription.id} (${subscription.status})`);

      // Cancel any other trialing subscriptions for this customer
      // This handles the case where a trial user checks out — their trial is only
      // canceled after successful payment, so abandoning checkout preserves trial access
      try {
        const existingSubs = await stripe.subscriptions.list({
          customer: customerId,
          status: 'trialing',
        });
        for (const trialSub of existingSubs.data) {
          if (trialSub.id !== subscriptionId) {
            console.log(`[Webhook] 🔄 Canceling previous trial subscription: ${trialSub.id}`);
            await stripe.subscriptions.cancel(trialSub.id);
          }
        }
      } catch (cancelError) {
        console.error('[Webhook] ⚠️ Error canceling trial subscriptions:', cancelError);
        // Don't fail the webhook — the new subscription is already active
      }

      // Convert and save the subscription data
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      console.log(`[Webhook] 💾 Saving subscription to Firestore for user ${userId}`);
      await SubscriptionService.saveSubscription(userId, subscriptionData);
      console.log(`[Webhook] ✅ Successfully saved subscription ${subscription.id} to Firestore`);

      // Reset AI credits when converting from trial to paid subscription
      // This ensures credits start fresh on the paid plan's allowance
      if (subscription.status === 'active') {
        console.log(`[Webhook] 🔄 Resetting AI credits for user ${userId} (new paid subscription)`);
        await SubscriptionService.resetAICredits(userId);
        console.log(`[Webhook] ✅ AI credits reset for user ${userId}`);
      }
    } else {
      console.log('[Webhook] ⚠️ No subscription in checkout session');
    }

    // Check if this is from onboarding - if so, trigger workspace setup tasks
    const isFromOnboarding = checkoutSession.metadata?.onboarding === 'true';
    const workspaceId = checkoutSession.metadata?.workspaceId;

    if (isFromOnboarding && workspaceId) {
      console.log(`[Webhook] 🏗️ Onboarding checkout detected for workspace: ${workspaceId}`);

      try {
        // Use the unified setup function (same logic as workspace creation)
        const result = await initializeWorkspaceSetup({
          workspaceId,
          userId,
        });

        console.log(`[Webhook] ✅ Workspace setup initialized:`, result);
      } catch (setupError) {
        console.error('[Webhook] ❌ Error during onboarding setup:', setupError);
        // Don't fail the webhook - setup tasks can be triggered manually
      }
    }
  } catch (error) {
    console.error('❌ Error handling checkout completed:', error);
    if (error instanceof Error) {
      console.error('❌ Error details:', error.message);
      console.error('❌ Error stack:', error.stack);
    }
  }
}

async function handlePaymentSucceeded(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    // Get subscription ID - in basil API (2025+), it's at parent.subscription_details.subscription
    const invoiceRaw = invoice as unknown as Record<string, unknown>;
    let subscriptionId: string | undefined = invoiceRaw['subscription'] as string | undefined;

    // If not found, try the parent field (basil API structure)
    if (!subscriptionId && invoiceRaw['parent']) {
      const parent = invoiceRaw['parent'] as { subscription_details?: { subscription?: string } } | null;
      subscriptionId = parent?.subscription_details?.subscription;
    }

    // If this is a subscription invoice, update the subscription status
    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);

      if (customerResponse.deleted) {
        return;
      }

      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;

      if (userId) {
        // FIX: Check if subscription was previously past_due and clear the grace period timestamp
        const previousSubscription = await SubscriptionService.getUserSubscription(userId);
        const wasPastDue = previousSubscription?.subscriptionStatus === 'past_due';

        if (wasPastDue && subscription.status === 'active') {
          console.log(`✅ [Webhook] Payment succeeded, subscription recovered from past_due for user ${userId}`);
          // Clear the subscriptionPastDueSince timestamp
          await SubscriptionService.updateSubscriptionStatus(
            userId,
            subscription.status as UserSubscription['subscriptionStatus'],
            {
              subscriptionPastDueSince: null,
            } as Partial<UserSubscription> & { subscriptionPastDueSince?: Date | null }
          );
        } else {
          await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
        }

        // Check billing_reason to determine if this is a renewal (new billing cycle)
        // billing_reason values:
        // - 'subscription_create' = first payment for new subscription
        // - 'subscription_cycle' = recurring payment for existing subscription
        // - 'subscription_update' = payment due to subscription changes
        const billingReason = (invoice as unknown as { billing_reason?: string }).billing_reason;
        console.log(`[Webhook] Invoice billing_reason: ${billingReason}`);

        if (billingReason === 'subscription_cycle' || billingReason === 'subscription_create') {
          // Reset AI credits on new billing cycle OR new subscription (e.g. trial → paid)
          console.log(`🔄 [Webhook] ${billingReason === 'subscription_create' ? 'New subscription' : 'New billing cycle'} payment for user ${userId}, resetting AI credits`);
          await SubscriptionService.resetAICredits(userId);
          console.log(`✅ [Webhook] AI credits reset for user ${userId}`);
        }

        console.log(`✅ [Webhook] Payment succeeded for user ${userId}, subscription status: ${subscription.status}`);
      } else {
        console.warn(`⚠️ [Webhook] Payment succeeded but no userId found in customer metadata for customer ${customer.id}`);
      }
    }
  } catch (error) {
    console.error('❌ Error handling payment succeeded:', error);
  }
}

async function handlePaymentFailed(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    // Get subscription ID - in basil API (2025+), it's at parent.subscription_details.subscription
    const invoiceRaw = invoice as unknown as Record<string, unknown>;
    let subscriptionId: string | undefined = invoiceRaw['subscription'] as string | undefined;

    // If not found, try the parent field (basil API structure)
    if (!subscriptionId && invoiceRaw['parent']) {
      const parent = invoiceRaw['parent'] as { subscription_details?: { subscription?: string } } | null;
      subscriptionId = parent?.subscription_details?.subscription;
    }

    // If this is a subscription invoice, update the subscription status
    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);

      if (customerResponse.deleted) {
        return;
      }

      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;

      if (userId) {
        // FIX: Track when subscription becomes past_due for grace period enforcement
        const previousSubscription = await SubscriptionService.getUserSubscription(userId);
        const isPastDue = subscription.status === 'past_due';
        const wasPastDue = previousSubscription?.subscriptionStatus === 'past_due';

        if (isPastDue && !wasPastDue) {
          // Subscription just became past_due - start grace period tracking
          console.log(`⚠️ [Webhook] Payment failed, subscription became past_due for user ${userId}, starting grace period`);
          await SubscriptionService.updateSubscriptionStatus(
            userId,
            subscription.status as UserSubscription['subscriptionStatus'],
            {
              subscriptionPastDueSince: new Date(),
            } as Partial<UserSubscription> & { subscriptionPastDueSince?: Date | null }
          );
        } else {
          await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
        }

        console.log(`⚠️ [Webhook] Payment failed for user ${userId}, subscription status: ${subscription.status}`);
      } else {
        console.warn(`⚠️ [Webhook] Payment failed but no userId found in customer metadata for customer ${customer.id}`);
      }
    }
  } catch (error) {
    console.error('❌ Error handling payment failed:', error);
  }
}

async function handleInvoiceUpcoming(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    if (!(invoice as Stripe.Invoice & { subscription?: string }).subscription) {
      return; // Not a subscription invoice
    }

    const subscription = await stripe.subscriptions.retrieve((invoice as Stripe.Invoice & { subscription?: string }).subscription as string);
    const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
    
    if (customerResponse.deleted) {
      return;
    }
    
    const customer = customerResponse as Stripe.Customer;
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    
    if (!userId) {
      return;
    }

    // Log upcoming invoice for monitoring
    console.log(`📧 Invoice upcoming for user ${userId}, subscription ${subscription.id}`);
    
    // The invoice.upcoming event is mainly for notification purposes
    // Actual credit reset happens on invoice.created or subscription.updated
  } catch (error) {
    console.error('❌ Error handling invoice upcoming:', error);
  }
}

async function handleInvoiceCreated(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    if (!(invoice as Stripe.Invoice & { subscription?: string }).subscription) {
      return; // Not a subscription invoice
    }

    const subscription = await stripe.subscriptions.retrieve((invoice as Stripe.Invoice & { subscription?: string }).subscription as string);
    const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
    
    if (customerResponse.deleted) {
      return;
    }
    
    const customer = customerResponse as Stripe.Customer;
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    
    if (!userId) {
      return;
    }

    // Log invoice creation for monitoring
    // AI credit reset is handled in subscription.updated event to avoid duplicate resets
    console.log(`📧 Invoice created for user ${userId}, subscription ${subscription.id}`);
  } catch (error) {
    console.error('❌ Error handling invoice created:', error);
  }
}
