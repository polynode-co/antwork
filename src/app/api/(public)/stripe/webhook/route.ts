import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { vertexSearchService } from '@/services/vertex-search-service';
import { DatastoreLimitService } from '@/services/datastore-limit-service';
import { adminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SearchConfig } from '@/types/database';

// Disable body parsing for webhook route to preserve raw body for signature verification
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  // Initialize Stripe only when the route is called
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json(
      { error: 'Stripe configuration missing' },
      { status: 500 }
    );
  }

  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json(
      { error: 'Stripe webhook configuration missing' },
      { status: 500 }
    );
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: '2025-07-30.basil',
  });

  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  // Get raw body as text for signature verification
  // Next.js App Router preserves raw body when using request.text()
  const body = await request.text();
  const sig = request.headers.get('stripe-signature');

  if (!sig) {
    console.error('Webhook signature missing');
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, sig!, endpointSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err);
    return NextResponse.json({ error: 'Webhook signature verification failed' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'setup_intent.succeeded':
        const setupIntent = event.data.object as Stripe.SetupIntent;
        console.log('Setup intent succeeded:', setupIntent.id);
        await handleSetupIntentSucceeded(setupIntent);
        break;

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
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Error processing webhook:', error);
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}

// Helper functions to handle subscription events
async function handleSetupIntentSucceeded(setupIntent: Stripe.SetupIntent) {
  try {
    const userId = setupIntent.metadata?.firebase_uid || setupIntent.metadata?.user_id;
    const workspaceId = setupIntent.metadata?.workspace_id;
    
    console.log(`✅ Setup intent succeeded for user ${userId}, workspace ${workspaceId}`);
    
    if (userId && workspaceId) {
      // Create Vertex AI Search datastore with URLs selected during onboarding
      try {
        console.log(`[Webhook] Creating Vertex AI Search datastore for workspace ${workspaceId}`);
        
        // Get brand DNA to retrieve website and selected pages
        const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
        const brandDnaDoc = await brandDnaRef.get();
        
        if (!brandDnaDoc.exists) {
          console.warn(`[Webhook] Brand DNA not found for workspace ${workspaceId}`);
          return;
        }
        
        const brandDna = brandDnaDoc.data();
        const website = brandDna?.brandIdentity?.website;
        const selectedPages = brandDna?.brandIdentity?.selectedPages || [];
        
        if (!website) {
          console.warn(`[Webhook] No website found in brand DNA for workspace ${workspaceId}`);
          return;
        }
        
        if (selectedPages.length === 0) {
          console.warn(`[Webhook] No selected pages found for workspace ${workspaceId}`);
          return;
        }
        
        // Enforce page limit based on subscription plan
        const limitResult = await DatastoreLimitService.enforcePageLimit(workspaceId, selectedPages);
        const pagesToIndex = limitResult.allowedPages;
        const pageLimit = limitResult.pageLimit;

        if (limitResult.limitExceeded) {
          console.log(
            `⚠️ [Webhook] Page limit exceeded for workspace ${workspaceId}. ` +
            `Requested: ${limitResult.requestedCount}, Limit: ${pageLimit}, Indexing: ${pagesToIndex.length}`
          );
        }

        // Save the page limit to brand DNA
        await brandDnaRef.update({
          'brandIdentity.pageLimit': pageLimit,
          'brandIdentity.selectedPages': pagesToIndex, // Update with enforced list
          updatedAt: Timestamp.now(),
        });
        
        console.log(`[Webhook] Creating datastore for ${website} with ${pagesToIndex.length} pages (limit: ${pageLimit})`);
        
        // Normalize domain (remove protocol, trailing slash, etc.)
        const domain = website.replace(/^https?:\/\//, '').replace(/\/$/, '').split('/')[0];
        
        // Create Data Store with selected URLs (enforced with limit)
        const dataStoreId = await vertexSearchService.createDataStoreWithUrls(
          workspaceId,
          domain,
          pagesToIndex
        );
        
        console.log(`[Webhook] Successfully created datastore: ${dataStoreId}`);
        
        // Update workspace with search config
        const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
        const now = Timestamp.now().toDate();
        const searchConfig: SearchConfig = {
          dataStoreId,
          status: 'verification_pending',
          domain,
          pageLimit, // Store the page limit
          indexedPagesCount: pagesToIndex.length, // Store initial count
          createdAt: now,
          updatedAt: now,
        };
        
        await workspaceRef.update({
          searchConfig,
          updatedAt: now,
        });
        
        console.log(`✅ Vertex AI Search setup complete for workspace ${workspaceId}`);
      } catch (error) {
        console.error('❌ Error creating Vertex AI Search datastore:', error);
        // Don't fail the webhook - just log the error
        // The user can still use the app, they just won't have search enabled
      }
    }
  } catch (error) {
    console.error('❌ Error handling setup intent succeeded:', error);
  }
}

async function handleSubscriptionCreated(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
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
    
    if (userId) {
      // Check if user already has an active subscription
      try {
        const existingSubscription = await SubscriptionService.getUserSubscription(userId);
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus)) {
          // Only cancel if this is a DIFFERENT subscription (duplicate)
          // If the subscription ID matches, it's the same subscription being processed
          if (existingSubscription.subscriptionId !== subscription.id) {
            // Cancel the new subscription to prevent duplicates
            console.log(`⚠️ Duplicate subscription detected. Canceling new subscription: ${subscription.id} (existing: ${existingSubscription.subscriptionId})`);
            try {
              await stripe.subscriptions.cancel(subscription.id);
            } catch (cancelError) {
              console.error('❌ Error canceling duplicate subscription:', cancelError);
            }
            
            return;
          } else {
            // Same subscription - already saved by confirm-payment-method endpoint
            // Just update it in case there are any changes
            console.log(`✓ Subscription ${subscription.id} already exists in Firestore, updating...`);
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
    } else {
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
      // Get the price ID to determine the plan
      const priceId = subscription.items?.data?.[0]?.price?.id;
      if (!priceId) {
        console.error('❌ No price ID found in subscription update:', subscription.id);
        return;
      }
      
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      
      // Get previous subscription data to check if billing period changed
      const previousSubscription = await SubscriptionService.getUserSubscription(userId);
      
      // Cast subscription to access period properties (Stripe uses snake_case in API responses)
      const subscriptionData = subscription as unknown as {
        id: string;
        status: string;
        current_period_start?: number;
        current_period_end?: number;
      };
      
      await SubscriptionService.updateSubscriptionStatus(
        userId,
        subscription.status as UserSubscription['subscriptionStatus'],
        {
          plan,
          subscriptionId: subscription.id,
          stripeCustomerId: customer.id,
          currentPeriodStart: typeof subscriptionData.current_period_start === 'number' 
            ? new Date(subscriptionData.current_period_start * 1000) 
            : undefined,
          currentPeriodEnd: typeof subscriptionData.current_period_end === 'number' 
            ? new Date(subscriptionData.current_period_end * 1000) 
            : undefined,
        }
      );
      
      // Check if plan changed - if so, update page limits for all workspaces
      const previousPlan = previousSubscription?.plan;
      const isTrialing = subscription.status === 'trialing';
      
      if (previousPlan !== plan || (previousSubscription?.subscriptionStatus !== 'trialing' && isTrialing)) {
        console.log(`[Webhook] Plan changed from ${previousPlan} to ${plan} (trialing: ${isTrialing}). Updating page limits...`);
        
        try {
          await DatastoreLimitService.updatePageLimitsForUser(userId, plan, isTrialing);
          console.log(`✅ [Webhook] Updated page limits for user ${userId}`);
        } catch (error) {
          console.error('❌ [Webhook] Error updating page limits:', error);
          // Don't fail the webhook - just log the error
        }
      }
      
      // Check if this is a new billing period (period start changed)
      if (previousSubscription?.currentPeriodStart && subscriptionData.current_period_start) {
        const previousPeriodStart = previousSubscription.currentPeriodStart.getTime() / 1000;
        const newPeriodStart = subscriptionData.current_period_start;
        
        // If period start changed, reset AI credits for new billing cycle
        if (previousPeriodStart !== newPeriodStart) {
          console.log(`🔄 Billing period changed for user ${userId}, resetting AI credits`);
          await SubscriptionService.resetAICredits(userId);
          console.log(`✅ AI credits reset for user ${userId}`);
        }
      }
    }
  } catch (error) {
    console.error('❌ Error handling subscription updated:', error);
  }
}

async function handleSubscriptionDeleted(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    // Try to retrieve the customer, but handle the case where it might be deleted
    let customer: Stripe.Customer | null = null;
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
    
    if (userId) {
      await SubscriptionService.updateSubscriptionStatus(userId, 'canceled');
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
    // Get Firebase UID from checkout session metadata
    const userId = checkoutSession.metadata?.firebase_uid || checkoutSession.metadata?.user_id;
    
    if (!userId) {
      return;
    }

    // Get the subscription from the checkout session
    if (checkoutSession.subscription) {
      const subscription = await stripe.subscriptions.retrieve(checkoutSession.subscription as string, {
        expand: ['items.data.price']
      });
      const customer = await stripe.customers.retrieve(subscription.customer as string);
      
      // Convert and save the subscription data
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );
      
      await SubscriptionService.saveSubscription(userId, subscriptionData);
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
    // If this is a subscription invoice, update the subscription status
    if ((invoice as Stripe.Invoice & { subscription?: string }).subscription) {
      const subscription = await stripe.subscriptions.retrieve((invoice as Stripe.Invoice & { subscription?: string }).subscription as string);
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      
      if (customerResponse.deleted) {
        return;
      }
      
      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
      
      if (userId) {
        await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
      }
    }
  } catch (error) {
    console.error('❌ Error handling payment succeeded:', error);
  }
}

async function handlePaymentFailed(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    // If this is a subscription invoice, update the subscription status
    if ((invoice as Stripe.Invoice & { subscription?: string }).subscription) {
      const subscription = await stripe.subscriptions.retrieve((invoice as Stripe.Invoice & { subscription?: string }).subscription as string);
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      
      if (customerResponse.deleted) {
        return;
      }
      
      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
      
      if (userId) {
        await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
      }
    }
  } catch (error) {
    console.error('❌ Error handling payment failed:', error);
  }
}

/**
 * Handle invoice.upcoming event
 * This fires before the invoice is finalized, useful for showing upcoming charges
 */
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

/**
 * Handle invoice.created event
 * This fires when a new invoice is created (including for new billing period)
 * Reset AI credits when a new billing period starts
 */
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

    // Check if this is the start of a new billing period
    // We can determine this by checking if the invoice period start matches subscription current_period_start
    // Cast subscription to access period properties (Stripe uses snake_case in API responses)
    const subscriptionData = subscription as unknown as {
      current_period_start?: number;
    };
    const invoicePeriodStart = invoice.period_start;
    const subscriptionPeriodStart = subscriptionData.current_period_start;
    
    // If invoice period matches subscription period, this is a new billing cycle
    if (subscriptionPeriodStart && invoicePeriodStart === subscriptionPeriodStart) {
      console.log(`🔄 New billing period started for user ${userId}, resetting AI credits`);
      
      // Reset AI credits for the new billing period
      await SubscriptionService.resetAICredits(userId);
      
      console.log(`✅ AI credits reset for user ${userId}`);
    }
  } catch (error) {
    console.error('❌ Error handling invoice created:', error);
  }
} 