/**
 * Stripe Usage Tracking Service
 * 
 * Handles recording AI credit usage to Stripe for consumption-based billing
 * when users exceed their monthly allocation.
 */

import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';
import { getPlanLimits, PlanType } from '@/lib/plan-limits';
import { getAdminDb, admin } from './firebase-admin';
import { getAICreditsMeteredPriceId, getAICreditsMeterEventName } from './stripe-price-ids';
import { TRIAL_AI_CREDITS } from './subscription-limits';

/**
 * Initialize Stripe client
 */
function getStripeClient(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY environment variable is not set');
  }
  
  return new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: '2025-07-30.basil',
  });
}

/**
 * Get user's subscription from Stripe
 */
async function getStripeSubscription(subscriptionId: string): Promise<Stripe.Subscription | null> {
  try {
    const stripe = getStripeClient();
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['items.data.price.product'],
    });
    return subscription;
  } catch (error) {
    console.error('Error retrieving Stripe subscription:', error);
    return null;
  }
}


/**
 * Add metered price subscription item to subscription if not present
 * Note: With Stripe Billing Meters (API 2025-03-31.basil+), subscription items
 * are still used for billing, but usage is recorded via meter events
 */
async function ensureMeteredPriceItem(
  subscriptionId: string,
  meteredPriceId: string
): Promise<Stripe.SubscriptionItem> {
  const stripe = getStripeClient();
  const subscription = await getStripeSubscription(subscriptionId);

  if (!subscription) {
    throw new Error(`Subscription ${subscriptionId} not found`);
  }

  // Check if metered price item already exists
  const existingItem = subscription.items.data.find(
    (item) => item.price.id === meteredPriceId
  );

  if (existingItem) {
    return existingItem;
  }

  // Add metered price item to subscription
  const subscriptionItem = await stripe.subscriptionItems.create({
    subscription: subscriptionId,
    price: meteredPriceId,
  });

  console.log(`✅ Added metered price item to subscription ${subscriptionId}`);
  return subscriptionItem;
}

/**
 * Check if user has exceeded their monthly AI credit allocation
 * Trial users get TRIAL_AI_CREDITS regardless of their chosen plan
 */
export async function hasExceededMonthlyAllocation(
  userId: string,
  creditsUsed: number
): Promise<boolean> {
  try {
    const subscription = await SubscriptionService.getUserSubscription(userId);
    
    if (!subscription || !['active', 'trialing'].includes(subscription.subscriptionStatus)) {
      // If no active or trialing subscription, they can't exceed allocation
      return false;
    }
    
    // Get user's plan and determine monthly allocation
    const effectivePlan = await SubscriptionService.getEffectivePlan(userId);
    const limits = getPlanLimits(effectivePlan as PlanType);
    
    // Trial users get fixed trial credits, non-trial users get their plan's credits
    const isTrialing = subscription.subscriptionStatus === 'trialing';
    const monthlyAllocation = isTrialing ? TRIAL_AI_CREDITS : limits.aiCredits;
    
    // Get current credits used from Firestore
    const adminDb = getAdminDb();
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const currentCreditsUsed = (userDoc.data()?.aiCreditsUsed as number) || 0;
    
    // Check if adding these credits would exceed allocation
    return (currentCreditsUsed + creditsUsed) > monthlyAllocation;
  } catch (error) {
    console.error('Error checking monthly allocation:', error);
    // On error, don't block usage but log it
    return false;
  }
}

/**
 * Get the number of credits that exceed the monthly allocation (overage)
 * Trial users get TRIAL_AI_CREDITS regardless of their chosen plan
 */
export async function getOverageCredits(
  userId: string,
  creditsToUse: number
): Promise<number> {
  try {
    const subscription = await SubscriptionService.getUserSubscription(userId);
    
    if (!subscription || !['active', 'trialing'].includes(subscription.subscriptionStatus)) {
      return 0;
    }
    
    // Get user's plan and determine monthly allocation
    const effectivePlan = await SubscriptionService.getEffectivePlan(userId);
    const limits = getPlanLimits(effectivePlan as PlanType);
    
    // Trial users get fixed trial credits, non-trial users get their plan's credits
    const isTrialing = subscription.subscriptionStatus === 'trialing';
    const monthlyAllocation = isTrialing ? TRIAL_AI_CREDITS : limits.aiCredits;
    
    // Get current credits used from Firestore
    const adminDb = getAdminDb();
    const userDoc = await adminDb.collection('users').doc(userId).get();
    const currentCreditsUsed = (userDoc.data()?.aiCreditsUsed as number) || 0;
    
    // Calculate total credits after this usage
    const totalCreditsAfter = currentCreditsUsed + creditsToUse;
    
    // Return only the overage amount (credits beyond allocation)
    if (totalCreditsAfter <= monthlyAllocation) {
      return 0;
    }
    
    // Calculate overage: how many credits exceed the allocation
    // If currentCreditsUsed is already over, all new credits are overage
    if (currentCreditsUsed >= monthlyAllocation) {
      return creditsToUse;
    }
    
    // Otherwise, only the portion that exceeds allocation is overage
    return totalCreditsAfter - monthlyAllocation;
  } catch (error) {
    console.error('Error calculating overage credits:', error);
    return 0;
  }
}

/**
 * Record AI credit usage to Stripe Billing Meters API
 * This is called when users exceed their monthly allocation
 *
 * Note: With Stripe API 2025-03-31.basil+, metered billing uses Billing Meters.
 * Usage is recorded via meter events, not the deprecated usage records API.
 */
export async function recordUsageToStripe(
  userId: string,
  creditsUsed: number
): Promise<void> {
  try {
    const subscription = await SubscriptionService.getUserSubscription(userId);

    if (!subscription || !subscription.subscriptionId) {
      console.warn(`No active subscription found for user ${userId}`);
      return;
    }

    if (subscription.subscriptionStatus !== 'active') {
      console.warn(`Subscription ${subscription.subscriptionId} is not active`);
      return;
    }

    if (!subscription.stripeCustomerId) {
      console.warn(`No Stripe customer ID for user ${userId}`);
      return;
    }

    const meteredPriceId = getAICreditsMeteredPriceId();
    const meterEventName = getAICreditsMeterEventName();
    const stripe = getStripeClient();

    // Ensure subscription has the metered price item (still needed for billing)
    await ensureMeteredPriceItem(subscription.subscriptionId, meteredPriceId);

    // Calculate overage credits (only record credits that exceed allocation)
    const overageCredits = await getOverageCredits(userId, creditsUsed);

    if (overageCredits <= 0) {
      // No overage, nothing to record
      return;
    }

    // Record usage to Stripe via Billing Meters API
    // Meter events use customer ID and are automatically aggregated by the meter
    await stripe.billing.meterEvents.create({
      event_name: meterEventName,
      payload: {
        stripe_customer_id: subscription.stripeCustomerId,
        value: String(overageCredits),
      },
      timestamp: Math.floor(Date.now() / 1000), // Unix timestamp in seconds
    });

    console.log(
      `✅ Recorded ${overageCredits} overage credits to Stripe meter for user ${userId}`
    );
  } catch (error) {
    console.error('Error recording usage to Stripe:', error);
    // Don't throw - we don't want to block the request if Stripe recording fails
    // The credits are still deducted from Firestore for tracking
  }
}

/**
 * Metadata for AI credit usage tracking
 */
export interface AICreditUsageMetadata {
  workspaceId?: string;
  workspaceName?: string;
  operation?: string; // e.g., 'generate-text', 'generate-image', 'intelligent-map-website', etc.
  model?: string; // e.g., 'gemini-2.5-flash', 'gemini-3-flash-preview', etc.
  campaignId?: string;
  postId?: string;
  tokenUsage?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

/**
 * Record AI credit usage with automatic overage handling
 * This is the main function to call from AI endpoints
 */
export async function recordAICreditUsage(
  userId: string,
  creditsUsed: number,
  metadata?: AICreditUsageMetadata
): Promise<void> {
  try {
    const adminDb = getAdminDb();

    // Check if this usage will exceed monthly allocation BEFORE incrementing
    // This determines if this specific usage is overage
    const overageCredits = await getOverageCredits(userId, creditsUsed);
    const isOverage = overageCredits > 0;

    // Always deduct credits from Firestore for tracking
    await SubscriptionService.incrementAICredits(userId, creditsUsed);

    // Store transaction history with overage flag
    const transactionData: {
      userId: string;
      creditsUsed: number;
      isOverage: boolean;
      overageCredits: number;
      workspaceId?: string;
      workspaceName?: string;
      operation?: string;
      model?: string;
      campaignId?: string;
      postId?: string;
      tokenUsage?: {
        promptTokens: number;
        outputTokens: number;
        totalTokens: number;
      };
      createdAt: admin.firestore.FieldValue;
    } = {
      userId,
      creditsUsed,
      isOverage,
      overageCredits, // How many of these credits are overage (could be partial)
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    if (metadata) {
      if (metadata.workspaceId) transactionData.workspaceId = metadata.workspaceId;
      if (metadata.workspaceName) transactionData.workspaceName = metadata.workspaceName;
      if (metadata.operation) transactionData.operation = metadata.operation;
      if (metadata.model) transactionData.model = metadata.model;
      if (metadata.campaignId) transactionData.campaignId = metadata.campaignId;
      if (metadata.postId) transactionData.postId = metadata.postId;
      if (metadata.tokenUsage) transactionData.tokenUsage = metadata.tokenUsage;
    }

    // Store in ai_credit_usage collection
    await adminDb.collection('ai_credit_usage').add(transactionData);

    // If there's overage, record to Stripe for billing
    if (isOverage) {
      await recordUsageToStripe(userId, creditsUsed);
    }
  } catch (error) {
    console.error('Error recording AI credit usage:', error);
    throw error;
  }
}

