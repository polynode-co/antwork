import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';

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

  const body = await request.text();
  const sig = request.headers.get('stripe-signature');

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
        console.log('Subscription created:', subscriptionCreated.id);
        await handleSubscriptionCreated(stripe, subscriptionCreated);
        break;

      case 'customer.subscription.updated':
        const subscriptionUpdated = event.data.object as Stripe.Subscription;
        console.log('Subscription updated:', subscriptionUpdated.id);
        await handleSubscriptionUpdated(stripe, subscriptionUpdated);
        break;

      case 'customer.subscription.deleted':
        const subscriptionDeleted = event.data.object as Stripe.Subscription;
        console.log('Subscription deleted:', subscriptionDeleted.id);
        await handleSubscriptionDeleted(stripe, subscriptionDeleted);
        break;

      case 'customer.deleted':
        const customerDeleted = event.data.object as Stripe.Customer;
        console.log('Customer deleted:', customerDeleted.id);
        await handleCustomerDeleted(customerDeleted);
        break;

      case 'invoice.payment_succeeded':
        const paymentSucceeded = event.data.object as Stripe.Invoice;
        console.log('Payment succeeded:', paymentSucceeded.id);
        await handlePaymentSucceeded(stripe, paymentSucceeded);
        break;

      case 'invoice.payment_failed':
        const paymentFailed = event.data.object as Stripe.Invoice;
        console.log('Payment failed:', paymentFailed.id);
        await handlePaymentFailed(stripe, paymentFailed);
        break;

      case 'checkout.session.completed':
        const checkoutCompleted = event.data.object as Stripe.Checkout.Session;
        console.log('Checkout completed:', checkoutCompleted.id);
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
    
    if (userId) {
      console.log('✅ Setup intent succeeded for user:', userId);
      // The actual payment method confirmation and trial start is handled by the confirm-payment-method endpoint
      // This webhook is mainly for logging/tracking purposes
    } else {
      console.log('⚠️ No Firebase UID found in setup intent metadata');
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
        console.log('⚠️ Customer was deleted:', subscription.customer);
        return;
      }
      customer = customerResponse as Stripe.Customer;
      console.log('🔍 Customer metadata:', customer.metadata);
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    } catch {
      console.log('⚠️ Customer not found:', subscription.customer);
      return;
    }
    
    if (userId) {
      // Check if user already has an active subscription
      try {
        const existingSubscription = await SubscriptionService.getUserSubscription(userId);
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus)) {
          console.log('⚠️ User already has an active subscription, canceling the new one:', existingSubscription.subscriptionId);
          
          // Cancel the new subscription to prevent duplicates
          try {
            await stripe.subscriptions.cancel(subscription.id);
            console.log('✅ Canceled duplicate subscription:', subscription.id);
          } catch (cancelError) {
            console.error('❌ Error canceling duplicate subscription:', cancelError);
          }
          
          return;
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
      console.log('✅ Subscription created and saved to Firestore for user:', userId);
    } else {
      console.log('⚠️ No Firebase UID found in customer metadata. Customer ID:', customer.id);
      console.log('📧 Customer email:', customer.email);
      
      // For testing purposes, you might want to create a test user
      // In production, this should never happen if metadata is set correctly
      if (process.env.NODE_ENV === 'development') {
        console.log('🧪 Development mode: Creating test subscription data');
        const testUserId = 'test_user_' + Date.now();
        const subscriptionData = SubscriptionService.convertStripeSubscription(
          testUserId,
          customer,
          subscription
        );
        
        await SubscriptionService.saveSubscription(testUserId, subscriptionData);
        console.log('✅ Test subscription created for:', testUserId);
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
        console.log('⚠️ Customer was deleted:', subscription.customer);
        return;
      }
      customer = customerResponse as Stripe.Customer;
      console.log('🔍 Customer metadata (update):', customer.metadata);
    } catch {
      console.log('⚠️ Customer not found:', subscription.customer);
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
      
      await SubscriptionService.updateSubscriptionStatus(
        userId,
        subscription.status as UserSubscription['subscriptionStatus'],
        {
          plan,
          subscriptionId: subscription.id,
          stripeCustomerId: customer.id,
        }
      );
      console.log('✅ Subscription updated in Firestore for user:', userId);
    } else {
      console.log('⚠️ No Firebase UID found for subscription update. Customer ID:', customer.id);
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
        console.log('⚠️ Customer was deleted:', subscription.customer);
        console.log('🔍 Trying to find user by subscription ID:', subscription.id);
        console.log('⚠️ Cannot process subscription deletion without customer data');
        return;
      }
      customer = customerResponse as Stripe.Customer;
      console.log('🔍 Customer metadata (delete):', customer.metadata);
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    } catch {
      console.log('⚠️ Customer not found (likely deleted):', subscription.customer);
      console.log('🔍 Trying to find user by subscription ID:', subscription.id);
      console.log('⚠️ Cannot process subscription deletion without customer data');
      return;
    }
    
    if (userId) {
      await SubscriptionService.updateSubscriptionStatus(userId, 'canceled');
      console.log('✅ Subscription canceled in Firestore for user:', userId);
    } else {
      console.log('⚠️ No Firebase UID found for subscription deletion. Customer ID:', customer?.id);
    }
  } catch (error) {
    console.error('❌ Error handling subscription deleted:', error);
  }
}

async function handleCustomerDeleted(customer: Stripe.Customer) {
  try {
    console.log('🔍 Customer metadata (customer deleted):', customer.metadata);
    
    // Get Firebase UID from customer metadata
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
    
    if (userId) {
      // Clear all subscription data and set user to free tier
      await SubscriptionService.clearSubscriptionData(userId);
      
      console.log('✅ Customer deletion processed - user subscription cleared for user:', userId);
    } else {
      console.log('⚠️ No Firebase UID found in customer metadata. Customer ID:', customer.id);
      console.log('📧 Customer email:', customer.email);
    }
  } catch (error) {
    console.error('❌ Error handling customer deleted:', error);
  }
}

async function handleCheckoutCompleted(stripe: Stripe, checkoutSession: Stripe.Checkout.Session) {
  try {
    console.log('🔍 Processing checkout completion...');
    console.log('🔍 Checkout session ID:', checkoutSession.id);
    console.log('🔍 Checkout session metadata:', checkoutSession.metadata);
    console.log('🔍 Checkout session mode:', checkoutSession.mode);
    console.log('🔍 Checkout session payment status:', checkoutSession.payment_status);
    
    // Get Firebase UID from checkout session metadata
    const userId = checkoutSession.metadata?.firebase_uid || checkoutSession.metadata?.user_id;
    
    if (!userId) {
      console.log('⚠️ No Firebase UID found in checkout session metadata');
      console.log('🔍 Available metadata keys:', Object.keys(checkoutSession.metadata || {}));
      return;
    }

    console.log('🔍 Found user ID:', userId);

    // Get the subscription from the checkout session
    if (checkoutSession.subscription) {
      console.log('🔍 Retrieving subscription:', checkoutSession.subscription);
      const subscription = await stripe.subscriptions.retrieve(checkoutSession.subscription as string, {
        expand: ['items.data.price']
      });
      const customer = await stripe.customers.retrieve(subscription.customer as string);
      
      console.log('🔍 Subscription from checkout:', subscription.id);
      console.log('🔍 Subscription status:', subscription.status);
      console.log('🔍 Subscription items:', subscription.items?.data?.map(item => ({
        priceId: item.price.id,
        productId: item.price.product
      })));
      console.log('🔍 Customer from checkout:', customer.id);
      
      // Convert and save the subscription data
      const subscriptionData = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );
      
      console.log('🔍 Converted subscription data:', subscriptionData);
      
      await SubscriptionService.saveSubscription(userId, subscriptionData);
      console.log('✅ Checkout completed - subscription saved for user:', userId);
    } else {
      console.log('⚠️ No subscription found in checkout session');
      console.log('🔍 Checkout session object keys:', Object.keys(checkoutSession));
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
        console.log('⚠️ Customer was deleted for payment succeeded:', subscription.customer);
        return;
      }
      
      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
      
      if (userId) {
        await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
        console.log('✅ Payment succeeded - subscription status updated for user:', userId);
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
        console.log('⚠️ Customer was deleted for payment failed:', subscription.customer);
        return;
      }
      
      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id;
      
      if (userId) {
        await SubscriptionService.updateSubscriptionStatus(userId, subscription.status as UserSubscription['subscriptionStatus']);
        console.log('✅ Payment failed - subscription status updated for user:', userId);
      }
    }
  } catch (error) {
    console.error('❌ Error handling payment failed:', error);
  }
} 