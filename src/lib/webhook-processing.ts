/**
 * Webhook Processing Utilities
 * 
 * Shared webhook processing logic for Stripe webhook events.
 */

import Stripe from 'stripe';
import { creditXCredits, X_CREDITS_FLOW } from '@/lib/billing/x-credits';
import { creditReferrerForInvoice } from '@/lib/referrals/referral-credit';
import {
  recordPartnerEarning,
  reversePartnerEarningForDispute,
  reversePartnerEarningForRefund,
} from '@/lib/partners/ledger';
import { attributePartnerAtCheckout } from '@/lib/partners/attribution';
import { syncChargeInvoices, syncStripeInvoice, VerifactiError } from '@/lib/billing/invoicing/ticketbai-invoicing';
import { partnerCodeFromSession } from '@/lib/partners/partner-code';
import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { SUBSCRIPTION_LIMITS } from './stripe-config';
import { getPlanFromProductId } from '@/lib/stripe-price-ids';
import {
  captureSubscriptionStarted,
  captureSubscriptionChanged,
  captureSubscriptionCancelled,
  capturePaymentFailed,
  syncPlanToPerson,
  captureAccountBillingActivated,
  captureAccountCheckoutAbandoned,
  type PaymentFailedDetails,
} from '@/lib/billing-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { abandonedAccountFields } from '@/lib/socials/account-billing';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';
import {
  ACCOUNT_BILLING_FLOW,
  getLiveAccountSubscription,
  syncAccountQuantity,
} from '@/lib/billing/account-subscription';
import {
  PRO_PLAN_FLOW,
  isProPlanSubscription,
  syncProSubscription,
} from '@/lib/billing/pro-subscription';
import { notifyPaymentFailed, readPaymentFailedFacts } from '@/lib/billing/past-due-notices';
import { daysPastDue, pastDueGraceLapsed } from '@/lib/billing/past-due';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';

/**
 * Stripe gives up on a delivery after 10 s, so its webhook sends a TicketBAI
 * document and leaves Batuz's answer to Verifacti's webhook or the reconcile
 * cron.
 */
const TICKETBAI_WEBHOOK_DEPS = { awaitAnswer: false } as const;

/**
 * Process a webhook event. The lines a delivery must leave in Cloud Logging
 * (the event received, then finished or failed with its `durationMs`, and the
 * TicketBAI outcome) go through `log`: production builds strip `console.log`
 * (next.config.mjs `removeConsole`).
 */
export async function processWebhookEvent(event: Stripe.Event, stripe: Stripe): Promise<void> {
  const eventFields = { scope: 'stripe.webhook', eventType: event.type, eventId: event.id };
  const startedAt = Date.now();
  log.info('[Webhook] Processing event', {
    ...eventFields,
    event: 'stripe_webhook_received',
    eventCreated: new Date(event.created * 1000).toISOString(),
  });
  try {
    await handleWebhookEvent(event, stripe, eventFields);
  } catch (error) {
    // error-reporting: log-only — rethrown to the route, which reports it.
    log.warn('[Webhook] Event failed', { ...eventFields, event: 'stripe_webhook_failed', durationMs: Date.now() - startedAt });
    throw error;
  }
  log.info('[Webhook] Finished processing event', {
    ...eventFields,
    event: 'stripe_webhook_processed',
    durationMs: Date.now() - startedAt,
  });
}

async function handleWebhookEvent(event: Stripe.Event, stripe: Stripe, eventFields: Record<string, unknown>): Promise<void> {
  // Free/Pro plan subscriptions have one handler for their whole lifecycle and
  // never reach the legacy plan handlers below, which would rewrite `plan`
  // from a price they do not know.
  if (
    event.type === 'customer.subscription.created' ||
    event.type === 'customer.subscription.updated' ||
    event.type === 'customer.subscription.deleted'
  ) {
    const subscription = event.data.object as Stripe.Subscription;
    if (isProPlanSubscription(subscription)) {
      await syncProSubscription(subscription);
      return;
    }
  }
  // X credits (post or link): a one-off payment, no subscription. Credited once the
  // payment is confirmed, which an async method does later
  // (`async_payment_succeeded`); a failed one never credits.
  if (
    (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') &&
    (event.data.object as Stripe.Checkout.Session).metadata?.flow === X_CREDITS_FLOW
  ) {
    await creditXCredits(event.data.object as Stripe.Checkout.Session);
    return;
  }
  if (
    (event.type === 'checkout.session.async_payment_failed' || event.type === 'checkout.session.expired') &&
    (event.data.object as Stripe.Checkout.Session).metadata?.flow === X_CREDITS_FLOW
  ) {
    return;
  }
  if (
    event.type === 'checkout.session.completed' &&
    (event.data.object as Stripe.Checkout.Session).metadata?.flow === PRO_PLAN_FLOW
  ) {
    // `customer.subscription.created` carries everything else; only a partner
    // code typed at Checkout (#3401) is read here.
    await attributeCheckoutPartner(stripe, event.data.object as Stripe.Checkout.Session);
    return;
  }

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

    case 'checkout.session.expired':
      await handleCheckoutExpired(event.data.object as Stripe.Checkout.Session);
      break;

    case 'customer.deleted':
      const customerDeleted = event.data.object as Stripe.Customer;
      await handleCustomerDeleted(customerDeleted);
      break;

    case 'invoice.payment_succeeded':
      const paymentSucceeded = event.data.object as Stripe.Invoice;
      await handlePaymentSucceeded(stripe, paymentSucceeded);
      await creditReferrer(stripe, paymentSucceeded);
      await creditPartner(stripe, paymentSucceeded);
      await issueTicketbaiInvoice(() => syncStripeInvoice(stripe, paymentSucceeded, TICKETBAI_WEBHOOK_DEPS), { invoiceId: paymentSucceeded.id });
      break;

    // The partner ledger's reversals (#3401). Only the partner program reads
    // these; the endpoint must list them (the infrastructure repo). A
    // failure throws to the route, which reports it and answers 500 so Stripe
    // retries (`CRITICAL_WEBHOOK_EVENTS`); the entries are idempotent.
    case 'charge.refunded': {
      const refunded = event.data.object as Stripe.Charge;
      await reversePartnerEarningForRefund(stripe, refunded);
      // The TicketBAI corrective for the refund, at the charge's own rate.
      await issueTicketbaiInvoice(() => syncChargeInvoices(stripe, refunded.id, TICKETBAI_WEBHOOK_DEPS), { chargeId: refunded.id });
      break;
    }

    case 'charge.dispute.created':
    case 'charge.dispute.closed':
      await reversePartnerEarningForDispute(
        stripe,
        event.data.object as Stripe.Dispute,
        event.type === 'charge.dispute.created' ? 'created' : 'closed'
      );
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
      log.info('[Webhook] Unhandled event type', { ...eventFields, event: 'stripe_webhook_unhandled' });
  }
}

// Helper functions to handle subscription events
/**
 * Is this a per-account subscription rather than a legacy plan subscription?
 *
 * THE THREE `customer.subscription.*` HANDLERS BELOW ARE FOR THE LEGACY PLAN
 * MODEL AND WILL DAMAGE A PER-ACCOUNT SUBSCRIPTION IF THEY SEE ONE. Observed in
 * dev on 2026-08-27: two per-account subscriptions were created 44 seconds
 * apart, `handleSubscriptionCreated` classified them as "genuine duplicates"
 * (its threshold is 10 seconds) and CANCELLED BOTH, one second after the
 * second one was paid for. The user was left with four connected accounts and
 * no subscription at all.
 *
 * The duplicate-creation defect that produced two subscriptions is fixed in
 * `getLiveAccountSubscription`. This guard is the second half: even one
 * per-account subscription must not pass through handlers that would rewrite
 * `plan`, `subscriptionId` and `subscriptionStatus` from a price these users do
 * not have a plan for — and a grandfathered user legitimately holds BOTH a plan
 * subscription and a per-account one, which the duplicate-canceller would read
 * as an error to correct.
 *
 * Set on `subscription_data.metadata` at Checkout, so it is present on the
 * subscription object from creation onward and survives every later update.
 */
function isAccountBillingSubscription(subscription: Stripe.Subscription): boolean {
  return (
    subscription.metadata?.flow === ACCOUNT_BILLING_FLOW ||
    // A Free/Pro plan subscription is no legacy plan either, so the invoice
    // handlers that ask this skip it too.
    subscription.metadata?.flow === PRO_PLAN_FLOW
  );
}

async function handleSubscriptionCreated(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    if (isAccountBillingSubscription(subscription)) {
      // Owned end to end by `handleCheckoutCompleted` -> `activatePendingAccounts`,
      // which stores the id as `accountSubscriptionId` and leaves `plan` alone.
      console.log(`[Webhook] per-account subscription ${subscription.id} — not a plan, skipping`);
      return;
    }
    console.log(`[Webhook] 🎯 Processing customer.subscription.created for ${subscription.id}`);
    
    let customer: Stripe.Customer;
    let userId = null;
    
    try {
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      if (customerResponse.deleted) {
        return;
      }
      customer = customerResponse as Stripe.Customer;
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;
    } catch (error) {
      // The worst of the swallows: a paying customer whose subscription is
      // never applied, indistinguishable from one who never subscribed.
      await reportServerError(error, 'stripe.customer_lookup', {
        $exception_fingerprint: 'stripe:customer_lookup',
        subscriptionId: subscription.id,
        phase: 'subscription_created',
      });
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
              // error-reporting: log-only — an advisory Stripe read inside a
              // longer flow; the branch below proceeds without it
              console.error(`❌ Error canceling subscription ${oldSub.id}:`, cancelError);
            }
          }
        }
      } else {
        console.log(`[Webhook] ✅ No other active subscriptions found for customer ${customer.id}`);
      }
    } catch (stripeCheckError) {
      // error-reporting: log-only — an advisory Stripe read inside a longer flow;
      // the branch below proceeds without it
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
        
        if (existingSubscription && ['active', 'trialing'].includes(existingSubscription.subscriptionStatus) && existingSubscription.subscriptionId) {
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
                  // error-reporting: log-only — an advisory Stripe read inside a
                  // longer flow; the branch below proceeds without it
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
        // error-reporting: log-only — an advisory Stripe read inside a longer
        // flow; the branch below proceeds without it
        console.error('❌ Error checking existing subscription:', checkError);
        // Continue with creating the subscription if we can't check existing ones
      }
      
      const subscriptionData = await SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );
      
      await SubscriptionService.saveSubscription(userId, subscriptionData);
      console.log(`[Webhook] ✅ Saved subscription ${subscription.id} for user ${userId}`);

      await captureSubscriptionStarted({
        userId,
        plan: subscriptionData.plan,
        subscriptionStatus: subscription.status,
        isTrial: subscription.status === 'trialing',
        interval: subscription.items?.data?.[0]?.price?.recurring?.interval ?? null,
      });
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
        const subscriptionData = await SubscriptionService.convertStripeSubscription(
          testUserId,
          customer,
          subscription
        );

        await SubscriptionService.saveSubscription(testUserId, subscriptionData);
      }
    }
  } catch (error) {
    // Reported, still swallowed: Stripe must keep getting its 200, or it
    // retries a webhook whose handler is broken rather than absent. The route's
    // own catch never sees this, which is why a subscription silently failing
    // to apply has always looked exactly like one that applied fine.
    await reportServerError(error, 'stripe.subscription_created', {
      $exception_fingerprint: 'stripe:subscription_created',
      subscriptionId: subscription.id,
    });
  }
}

async function handleSubscriptionUpdated(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    if (isAccountBillingSubscription(subscription)) {
      // Every quantity change fires this. Left alone: the quantity IS the state,
      // Firestore is its source of truth, and there is no plan to re-derive.
      return;
    }

    let customer: Stripe.Customer;

    try {
      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
      if (customerResponse.deleted) {
        return;
      }
      customer = customerResponse as Stripe.Customer;
    } catch (error) {
      await reportServerError(error, 'stripe.customer_lookup', {
        $exception_fingerprint: 'stripe:customer_lookup',
        subscriptionId: subscription.id,
        phase: 'subscription_updated',
      });
      return;
    }

    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;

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
        if (subscription.status === 'active') await captureLegacyRecovered(userId, previousSubscription);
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
        // Separate the movements: a trial converting and a downgrade are
        // different signals, and they must not be summed together as one
        // "changed" count.
        const reason = trialEnded
          ? 'trial_converted'
          : isPastDue && !wasPastDue
            ? 'past_due'
            : wasPastDue && !isPastDue
              ? 'recovered'
              : previousPlan && previousPlan !== plan
                ? 'changed'
                : 'changed';

        await captureSubscriptionChanged({
          userId,
          plan,
          subscriptionStatus: subscription.status,
          fromPlan: previousPlan ?? null,
          fromStatus: previousSubscription?.subscriptionStatus ?? null,
          reason,
        });
      }
      // with billing_reason='subscription_cycle' (basil API 2025+)
    } else {
      // FIX: Log warning when userId is missing
      console.warn(`⚠️ [Webhook] No userId found in customer metadata for subscription update ${subscription.id}`);
      console.warn(`⚠️ [Webhook] Customer ${customer.id} metadata:`, customer.metadata);
    }
  } catch (error) {
    await reportServerError(error, 'stripe.subscription_updated', {
      $exception_fingerprint: 'stripe:subscription_updated',
      subscriptionId: subscription.id,
    });
  }
}

async function handleSubscriptionDeleted(stripe: Stripe, subscription: Stripe.Subscription) {
  try {
    if (isAccountBillingSubscription(subscription)) {
      // Drop the stored id so the next connection opens a fresh checkout rather
      // than trying to add a seat to a dead subscription. Deliberately does NOT
      // touch `plan` — a usage-billed user has no plan to downgrade, and a
      // grandfathered one must keep the plan their OTHER subscription pays for.
      await clearAccountSubscription(subscription);
      return;
    }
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
      userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;
      console.log(`[Webhook] 🚨 User ID from customer metadata: ${userId}`);
    } catch (retrieveError) {
      // error-reporting: log-only — an advisory Stripe read inside a longer flow;
      // the branch below proceeds without it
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

            const subscriptionData = await SubscriptionService.convertStripeSubscription(
              userId,
              customer!,
              activeSubscription
            );
            await SubscriptionService.saveSubscription(userId, subscriptionData);
            console.log(`[Webhook] ✅ Updated Firestore with active subscription ${activeSubscription.id}`);
          } else {
            // No other active subscriptions — graceful downgrade to free plan
            console.log(`[Webhook] 💾 No other active subscriptions found, downgrading user ${userId} to free plan`);
            await SubscriptionService.downgradeToFreePlan(userId);
            console.log(`[Webhook] ✅ Downgraded user to free plan`);

            await captureSubscriptionCancelled({
              userId,
              previousPlan: existingSubscription?.plan ?? null,
            });
          }
        } catch (checkError) {
          // Report and leave state alone. This branch used to downgrade, so a
          // transient Stripe read error took a paying customer to the free plan
          // — the previous comment here described that as a known hazard rather
          // than fixing it.
          //
          // Not downgrading is the safe direction: a subscription that really
          // did end reconciles on the next `customer.subscription.updated`, on
          // the 24h `lastSyncedAt` staleness re-sync in
          // `/api/user/subscription`, or on the next webhook delivery. Stripe
          // retries this event, because `customer.subscription.deleted` is in
          // CRITICAL_WEBHOOK_EVENTS. Over-granting for a few minutes costs
          // nothing; wrongly revoking a paying customer's access costs trust.
          await reportServerError(checkError, 'stripe.check_other_subscriptions', {
            distinctId: userId,
          });
          throw checkError;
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
          // error-reporting: log-only — an advisory Stripe read inside a longer
          // flow; the branch below proceeds without it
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
    await reportServerError(error, 'stripe.subscription_deleted', {
      $exception_fingerprint: 'stripe:subscription_deleted',
      subscriptionId: subscription.id,
    });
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
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.customer_deleted');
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

    // Per-account billing is a different animal from a plan upgrade: it does
    // not set `plan`, and it activates the accounts the user was mid-way
    // through connecting. Routed away before `saveSubscription` can overwrite
    // a grandfathered plan with the usage price's resolution.
    if (checkoutSession.metadata?.flow === ACCOUNT_BILLING_FLOW) {
      await activatePendingAccounts(userId, checkoutSession);
      return;
    }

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
        // error-reporting: log-only — an advisory Stripe read inside a longer
        // flow; the branch below proceeds without it
        console.error('[Webhook] ⚠️ Error canceling trial subscriptions:', cancelError);
        // Don't fail the webhook — the new subscription is already active
      }

      // Convert and save the subscription data
      const subscriptionData = await SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      console.log(`[Webhook] 💾 Saving subscription to Firestore for user ${userId}`);
      await SubscriptionService.saveSubscription(userId, subscriptionData);
      console.log(`[Webhook] ✅ Successfully saved subscription ${subscription.id} to Firestore`);

    } else {
      console.log('[Webhook] ⚠️ No subscription in checkout session');
    }
  } catch (error) {
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.checkout_completed');
  }
}

async function handlePaymentSucceeded(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const subscriptionId = subscriptionIdFrom(invoice);

    // If this is a subscription invoice, update the subscription status
    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);

      // A per-account invoice is NOT a plan event. Without this, an unpaid $5
      // seat writes the plan-level `subscriptionStatus: 'past_due'` and
      // `subscriptionPastDueSince`, which starts the seven-day clock in
      // `verifySubscriptionAccess` and then denies the user ALL API access. A
      // grandfathered user holding both subscriptions has the two statuses
      // overwrite one field. The three `customer.subscription.*` handlers have
      // carried this guard since the duplicate-subscription incident; these two
      // were missed.
      //
      // Per-account dunning is deliberately NOT handled here. `past_due` still
      // counts as live for seat additions, so a card failure never answers
      // itself by selling a second subscription, and degradation for unpaid
      // seats is a separate decision that has not been taken.
      if (isAccountBillingSubscription(subscription)) {
        return;
      }

      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);

      if (customerResponse.deleted) {
        return;
      }

      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;

      if (userId) {
        // FIX: Check if subscription was previously past_due and clear the grace period timestamp
        const previousSubscription = await SubscriptionService.getUserSubscription(userId);
        const wasPastDue = previousSubscription?.subscriptionStatus === 'past_due';

        if (wasPastDue && subscription.status === 'active') {
          console.log(`✅ [Webhook] Payment succeeded, subscription recovered from past_due for user ${userId}`);
          await captureLegacyRecovered(userId, previousSubscription);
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

        // Person only, NO event. A renewal is the card being charged, not
        // something the user did; putting it in the event stream would drop
        // "user absent, payment taken" into every activity funnel. The tier
        // still has to stay current, which is what this does.
        await syncPlanToPerson({
          userId,
          plan: previousSubscription?.plan ?? null,
          subscriptionStatus: subscription.status,
        });

        console.log(`✅ [Webhook] Payment succeeded for user ${userId}, subscription status: ${subscription.status}`);
      } else {
        console.warn(`⚠️ [Webhook] Payment succeeded but no userId found in customer metadata for customer ${customer.id}`);
      }
    }
  } catch (error) {
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.payment_succeeded');
  }
}

/**
 * The referral credit for a paid invoice (`creditReferrerForInvoice`). Its own
 * handler, after the subscription one: a failure here must not undo the
 * payment's own bookkeeping, and is reported so Stripe's retry is not the only
 * trace (the credit is idempotent per invoice).
 */
async function creditReferrer(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const outcome = await creditReferrerForInvoice(stripe, invoice);
    if (outcome.credited) {
      console.log(`[Webhook] Referral credit ${outcome.amount} ${outcome.currency} to ${outcome.referrerId} for invoice ${invoice.id}`);
    }
  } catch (error) {
    await reportServerError(error, 'stripe.referral_credit', { invoiceId: invoice.id });
  }
}

/**
 * The partner's earning on a paid invoice (`recordPartnerEarning`): its own
 * handler, like the referral credit, so a failure here never undoes the
 * payment's bookkeeping. Reported, and idempotent per invoice, so Stripe's
 * retry can record it later.
 */
async function creditPartner(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const outcome = await recordPartnerEarning(stripe, invoice);
    if (outcome.recorded) {
      console.log(`[Webhook] Partner earning ${outcome.amount} ${outcome.currency} to ${outcome.partnerUid} for invoice ${invoice.id}`);
    }
  } catch (error) {
    await reportServerError(error, 'stripe.partner_earning', { invoiceId: invoice.id });
  }
}

/**
 * The TicketBAI invoice (or refund corrective) of a paid charge, through
 * Verifacti (`billing/invoicing/ticketbai-invoicing.ts`), last in its event so
 * a failure here never undoes the payment's own bookkeeping. The record keeps
 * the failure for the admin list either way. A failure a later attempt can
 * fix (Verifacti or Stripe unreachable, a 5xx, a rate limit) is thrown: the
 * route answers 500 and Stripe delivers the event again, and every step
 * before this one is idempotent, the invoice number included. A request
 * Verifacti refused (another 4xx) would be refused again, so it is reported
 * once and waits for an admin instead.
 */
async function issueTicketbaiInvoice(run: () => Promise<unknown>, context: Record<string, unknown>) {
  const startedAt = Date.now();
  try {
    const outcome = await run();
    log.info('[Webhook] TicketBAI invoice', {
      ...context,
      scope: 'stripe.ticketbai_invoice',
      event: 'ticketbai_invoice_synced',
      outcome,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const status = error instanceof VerifactiError ? error.status : null;
    const retryable = status === null || (error instanceof VerifactiError && error.retryable);
    if (retryable) throw error;
    await reportServerError(error, 'stripe.ticketbai_invoice', { ...context, status });
  }
}

/**
 * A partner code typed at Checkout attributes a customer nobody has yet, and
 * the invoice that Checkout already paid is recorded at once: its
 * `invoice.payment_succeeded` may have arrived before this event and found no
 * partner. Reported and swallowed: the subscription itself is unaffected.
 */
async function attributeCheckoutPartner(stripe: Stripe, session: Stripe.Checkout.Session) {
  const code = partnerCodeFromSession(session);
  const userId = session.metadata?.firebase_uid || session.client_reference_id;
  if (!code || !userId) return;
  try {
    const partner = await attributePartnerAtCheckout(userId, code);
    const invoiceId = typeof session.invoice === 'string' ? session.invoice : session.invoice?.id;
    if (partner && invoiceId) {
      const invoice = await stripe.invoices.retrieve(invoiceId);
      if (invoice.status === 'paid') await creditPartner(stripe, invoice);
    }
  } catch (error) {
    await reportServerError(error, 'stripe.partner_checkout_code', { sessionId: session.id });
  }
}

/**
 * `payment_recovered` for an old-model subscription paid again after a failed
 * renewal. Both `customer.subscription.updated` and `invoice.payment_succeeded`
 * can be the first to see it; whichever is writes the status, so the other no
 * longer finds it past due and the event is sent once.
 */
async function captureLegacyRecovered(userId: string, previous: UserSubscription | null): Promise<void> {
  const nowMs = Date.now();
  const since = previous?.subscriptionPastDueSince;
  await captureServer(userId, EVENTS.PAYMENT_RECOVERED, {
    plan: previous?.plan ?? null,
    days_to_recover: daysPastDue(since, nowMs),
    within_grace: !pastDueGraceLapsed('past_due', since, nowMs),
    billing_model: 'legacy',
  });
}

/**
 * The past-due email's trigger. A failure here is reported and swallowed: the
 * payment state is already written, and Stripe retrying the whole webhook
 * would not make the notice any more likely to work.
 */
async function notifyPastDue(
  userId: string,
  invoice: Stripe.Invoice,
  subscription: Stripe.Subscription,
  model: 'plans' | 'legacy'
): Promise<void> {
  try {
    await notifyPaymentFailed(userId, invoice, subscription, model);
  } catch (error) {
    await reportServerError(error, 'stripe.payment_failed_notice', { distinctId: userId, invoiceId: invoice.id });
  }
}

/**
 * The plan, status and grace end that `payment_failed` carries for a plan
 * renewal. `null` when the user cannot be read: the event still goes out, with
 * less in it, and the notice after it reports its own failure.
 */
async function planPaymentFailedDetails(
  userId: string,
  invoice: Stripe.Invoice,
  subscription: Stripe.Subscription
): Promise<PaymentFailedDetails | null> {
  try {
    const facts = await readPaymentFailedFacts(userId, invoice, 'plans');
    if (!facts) return null;
    return {
      billingModel: 'plans',
      plan: facts.plan,
      planId: facts.planId,
      planName: facts.planName,
      status: subscription.status,
      graceEndsAt: new Date(facts.graceEndMs).toISOString(),
    };
  } catch (error) {
    // error-reporting: log-only — only the event's detail is lost; the past-due notice reads the same user and reports
    console.error('[Webhook] payment_failed details unavailable', error);
    return null;
  }
}

async function handlePaymentFailed(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const subscriptionId = subscriptionIdFrom(invoice);

    // If this is a subscription invoice, update the subscription status
    if (subscriptionId) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);

      // A per-account invoice is NOT a plan event. Without this, an unpaid $5
      // seat writes the plan-level `subscriptionStatus: 'past_due'` and
      // `subscriptionPastDueSince`, which starts the seven-day clock in
      // `verifySubscriptionAccess` and then denies the user ALL API access. A
      // grandfathered user holding both subscriptions has the two statuses
      // overwrite one field. The three `customer.subscription.*` handlers have
      // carried this guard since the duplicate-subscription incident; these two
      // were missed.
      //
      // Per-account dunning is deliberately NOT handled here. `past_due` still
      // counts as live for seat additions, so a card failure never answers
      // itself by selling a second subscription, and degradation for unpaid
      // seats is a separate decision that has not been taken.
      if (isAccountBillingSubscription(subscription)) {
        // Not handled is not the same as not reported. Involuntary churn on a
        // per-account subscription was invisible: this guard returned before
        // `capturePaymentFailed` ever ran.
        //
        // The uid comes from `subscription.metadata.firebase_uid`, set at
        // Checkout, rather than from a customer fetch — the fetch happens below
        // the guard, and moving it would change the Stripe call pattern of a
        // live handler for the sake of an event.
        //
        // NO person property. A grandfathered user holds both subscriptions and
        // their two statuses would collide on one `subscription_status` — the
        // analytics twin of the Firestore hazard this guard exists for. The
        // status rides the event, where it cannot overwrite anything.
        // A paid plan's renewal: the event names the plan, its status and the
        // grace end, which the internal alert shows; then the "update your
        // card" email, once per invoice (`past-due-notices.ts`). The plan's own
        // status and grace stamp come from `customer.subscription.updated`
        // (`syncProSubscription`).
        const planUserId = subscription.metadata?.firebase_uid;
        await capturePaymentFailed({
          userId: planUserId ?? null,
          becamePastDue: subscription.status === 'past_due',
          details:
            isProPlanSubscription(subscription) && planUserId
              ? await planPaymentFailedDetails(planUserId, invoice, subscription)
              : null,
        });
        if (isProPlanSubscription(subscription) && planUserId) {
          await notifyPastDue(planUserId, invoice, subscription, 'plans');
        }
        return;
      }

      const customerResponse = await stripe.customers.retrieve(subscription.customer as string);

      if (customerResponse.deleted) {
        return;
      }

      const customer = customerResponse as Stripe.Customer;
      const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;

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

        await capturePaymentFailed({
          userId,
          plan: previousSubscription?.plan ?? null,
          subscriptionStatus: subscription.status,
          // Involuntary churn only starts when the grace period does. A retry
          // that fails while already past_due is not a new churn event.
          becamePastDue: isPastDue && !wasPastDue,
        });
        await notifyPastDue(userId, invoice, subscription, 'legacy');

        console.log(`⚠️ [Webhook] Payment failed for user ${userId}, subscription status: ${subscription.status}`);
      } else {
        console.warn(`⚠️ [Webhook] Payment failed but no userId found in customer metadata for customer ${customer.id}`);
      }
    }
  } catch (error) {
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.payment_failed');
  }
}

/**
 * The subscription id on an invoice, across Stripe API versions.
 *
 * Basil (2025-08-27, which this client is pinned to) moved it from
 * `invoice.subscription` to `invoice.parent.subscription_details.subscription`.
 * `handlePaymentSucceeded` and `handlePaymentFailed` were updated;
 * `handleInvoiceUpcoming` and `handleInvoiceCreated` were not, so both opened
 * with `if (!invoice.subscription) return` and had been silently returning early
 * for **every** `invoice.upcoming` and `invoice.created` event since the
 * upgrade. Neither handler had run once, and the reporting added to their catch
 * blocks could never fire because the try body was unreachable.
 *
 * One helper, four call sites, so the next API move is a single edit.
 */
function subscriptionIdFrom(invoice: Stripe.Invoice): string | undefined {
  const raw = invoice as unknown as Record<string, unknown>;
  const direct = raw['subscription'] as string | undefined;
  if (direct) {
    return direct;
  }
  const parent = raw['parent'] as
    | { subscription_details?: { subscription?: string } }
    | null
    | undefined;
  return parent?.subscription_details?.subscription;
}

async function handleInvoiceUpcoming(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const subscriptionId = subscriptionIdFrom(invoice);
    if (!subscriptionId) {
      return; // Not a subscription invoice
    }

    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
    
    if (customerResponse.deleted) {
      return;
    }
    
    const customer = customerResponse as Stripe.Customer;
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;
    
    if (!userId) {
      return;
    }

    // Log upcoming invoice for monitoring
    console.log(`📧 Invoice upcoming for user ${userId}, subscription ${subscription.id}`);
    
    // The invoice.upcoming event is mainly for notification purposes
    // Actual credit reset happens on invoice.created or subscription.updated
  } catch (error) {
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.invoice_upcoming');
  }
}

async function handleInvoiceCreated(stripe: Stripe, invoice: Stripe.Invoice) {
  try {
    const subscriptionId = subscriptionIdFrom(invoice);
    if (!subscriptionId) {
      return; // Not a subscription invoice
    }

    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const customerResponse = await stripe.customers.retrieve(subscription.customer as string);
    
    if (customerResponse.deleted) {
      return;
    }
    
    const customer = customerResponse as Stripe.Customer;
    const userId = customer.metadata?.firebase_uid || customer.metadata?.user_id || subscription.metadata?.firebase_uid;
    
    if (!userId) {
      return;
    }

    // Log invoice creation for monitoring
    // AI credit reset is handled in subscription.updated event to avoid duplicate resets
    console.log(`📧 Invoice created for user ${userId}, subscription ${subscription.id}`);
  } catch (error) {
    // Reported: this is a top-level Stripe webhook handler. Swallowing here
    // means the event was acknowledged with a 200 and then did nothing, so
    // Stripe never retries and our billing state silently diverges from theirs
    // with no other signal anywhere.
    await reportServerError(error, 'stripe.invoice_created');
  }
}

/**
 * Turn the accounts a user was connecting into billable ones, now they have paid.
 *
 * Idempotent, because Stripe can deliver this twice and there is no event-id
 * ledger in this file: an account already `billable` is skipped, and the
 * quantity is resolved by counting Firestore rather than by trusting the id
 * list, so a replay converges instead of double-counting.
 */
async function activatePendingAccounts(
  userId: string,
  checkoutSession: Stripe.Checkout.Session
): Promise<void> {
  const adminDb = getAdminDb();
  const subscriptionId = (checkoutSession.subscription as string | null) ?? null;

  // Read BEFORE the write below, which is the first thing to set this field.
  // An absent id here means this checkout is what turned them into a customer,
  // which is the distinction `is_first_payment` carries. Reading it afterwards
  // would make every activation look like a first payment.
  const hadSubscriptionBefore = Boolean(
    (await adminDb.collection('users').doc(userId).get()).data()?.accountSubscriptionId
  );

  if (subscriptionId) {
    // BACKSTOP for a second paid checkout. `supersedeOpenAccountCheckouts`
    // expires older sessions, but if one is paid anyway the write below would
    // orphan the live subscription it replaces, still billing every month.
    // Reported, not repaired: which one to cancel and what to refund is a
    // human call. The new id is still stored so the accounts just paid for
    // activate.
    try {
      const previous = await getLiveAccountSubscription(userId);
      if (previous && previous.id !== subscriptionId) {
        await reportServerError(
          new Error('Second live per-account subscription on one user'),
          'billing.duplicate_account_subscription',
          {
            distinctId: userId,
            $exception_fingerprint: 'billing:duplicate_account_subscription',
            previousSubscriptionId: previous.id,
            subscriptionId,
            checkoutSessionId: checkoutSession.id,
          }
        );
      }
    } catch (error) {
      // error-reporting: log-only — the check is advisory, and a Stripe
      // failure here must not stop the accounts just paid for from activating.
      console.error('[Webhook] duplicate-subscription check failed', error);
    }

    // Stored separately from `subscriptionId`, which belongs to the legacy plan
    // subscription. A user can hold both during grandfathering.
    await adminDb.collection('users').doc(userId).set(
      {
        accountSubscriptionId: subscriptionId,
        updatedAt: Timestamp.now(),
      },
      { merge: true }
    );
  }

  const pending = await adminDb
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .where('billingState', '==', 'pending_payment')
    .get();

  let activated = 0;
  const platforms: string[] = [];
  for (const doc of pending.docs) {
    await doc.ref.update({
      billingState: 'billable',
      isActive: true,
      billableSince: Timestamp.now(),
      pendingCheckoutSessionId: FieldValue.delete(),
      updatedAt: Timestamp.now(),
    });
    const platform = doc.data()?.platform as string | undefined;
    if (platform) platforms.push(platform);
    activated += 1;
  }

  // Counting Firestore, not the metadata id list, is what makes a replay safe.
  const sync = await syncAccountQuantity(userId);

  console.log(`[Webhook] ✅ Activated ${activated} pending account(s) for ${userId}`);

  // First revenue. Until now this moment produced a console.log and nothing
  // else — no event, no person property — because `handleCheckoutCompleted`
  // routes per-account sessions here before reaching any of the legacy
  // emitters.
  //
  // `isFirstPayment` keys off whether the user already had a subscription id
  // when this ran: the write above is the first one to set it, so an absent id
  // means this checkout is what made them a customer.
  //
  // Emitted after the writes and after the sync, so `billableAccounts` is the
  // number the invoice will agree with rather than the one from a moment
  // earlier. `sync.billable` is already read; recounting would cost two more
  // Firestore queries at a different instant.
  await captureAccountBillingActivated({
    userId,
    via: 'checkout',
    trigger: 'webhook',
    platforms,
    accountsActivated: activated,
    billableAccounts: sync.billable ?? activated,
    isFirstPayment: !hadSubscriptionBefore,
    isPayment: true,
    checkoutSessionId: checkoutSession.id,
  });
}

/**
 * Forget a per-account subscription that no longer exists.
 *
 * Resolved from `subscription.metadata.firebase_uid` rather than the customer,
 * because the customer may already be gone by the time this arrives. Guarded on
 * the stored id matching: a stale `deleted` for a subscription the user has
 * already replaced must not clear the live one.
 */
async function clearAccountSubscription(subscription: Stripe.Subscription): Promise<void> {
  const userId = subscription.metadata?.firebase_uid;
  if (!userId) return;

  const adminDb = getAdminDb();
  const ref = adminDb.collection('users').doc(userId);
  const stored = (await ref.get()).data()?.accountSubscriptionId as string | undefined;
  if (stored !== subscription.id) return;

  await ref.set(
    {
      accountSubscriptionId: FieldValue.delete(),
      updatedAt: Timestamp.now(),
    },
    { merge: true }
  );
  console.log(`[Webhook] cleared accountSubscriptionId for ${userId}`);
}

/**
 * The user walked away from the checkout.
 *
 * Discards the stored OAuth tokens rather than merely marking the row: holding
 * an unpaid user's platform credentials indefinitely is a data-minimisation
 * problem and sits badly against Meta and LinkedIn's terms. The document itself
 * is kept so a later reconnect can stitch back to the same id and not orphan
 * anything that referenced it.
 */
async function handleCheckoutExpired(checkoutSession: Stripe.Checkout.Session): Promise<void> {
  const userId = checkoutSession.metadata?.firebase_uid;
  if (!userId || checkoutSession.metadata?.flow !== ACCOUNT_BILLING_FLOW) {
    return;
  }

  const adminDb = getAdminDb();
  const pending = await adminDb
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .where('billingState', '==', 'pending_payment')
    .get();

  const platforms: string[] = [];
  let released = 0;
  for (const doc of pending.docs) {
    if (doc.data().pendingCheckoutSessionId !== checkoutSession.id) {
      continue;
    }
    await doc.ref.update({ ...abandonedAccountFields(), ...youtubeDeletionStamp(doc.data(), 'disconnected') });
    const platform = doc.data()?.platform as string | undefined;
    if (platform) platforms.push(platform);
    released += 1;
  }

  console.log(`[Webhook] 🧹 Released abandoned checkout ${checkoutSession.id}`);

  // Expired by `supersedeOpenAccountCheckouts` because the user opened a newer
  // checkout. Not an abandonment: counting it would log one per paywall hit.
  if (checkoutSession.metadata?.superseded_by) {
    return;
  }

  // An expired session leaves no artefact in any
  // synced Stripe table, so without this the difference between "nobody
  // reached checkout" and "everybody reached it and left" is unmeasurable.
  //
  // `released` also counts the OAuth work thrown away: each of these accounts
  // had its tokens taken and then discarded unused.
  await captureAccountCheckoutAbandoned({
    userId,
    reason: 'expired',
    checkoutSessionId: checkoutSession.id,
    releasedAccounts: released,
    platforms,
  });
}
