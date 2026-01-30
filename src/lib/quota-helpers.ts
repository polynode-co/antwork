/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 * 
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb } from './firebase-admin';
import { type PlanType, PLAN_LIMITS } from './plan-limits';
import { TRIAL_AI_CREDITS } from './subscription-limits';

/**
 * Get effective plan for a user
 * Returns the user's actual plan (trial users now get their chosen plan's limits)
 */
async function getEffectivePlan(userId: string): Promise<PlanType> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  
  // Return the user's actual plan (trial users also get their chosen plan's limits, except AI credits)
  return (userData?.plan as PlanType) || 'starter';
}

/**
 * Check if user is currently in trial period
 */
async function isUserTrialing(userId: string): Promise<boolean> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const subscriptionStatus = userData?.subscriptionStatus as string | undefined;
  return subscriptionStatus === 'trialing';
}

/**
 * Check if user has completed onboarding (has a subscription)
 * Subscription existence is the single source of truth for onboarding completion
 */
async function hasCompletedOnboarding(userId: string): Promise<boolean> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();

  // User has completed onboarding if they have a subscription status (set by Stripe webhook)
  const subscriptionStatus = userData?.subscriptionStatus as string | undefined;
  return subscriptionStatus === 'active' || subscriptionStatus === 'trialing';
}

/**
 * Check if user can create a new social account
 * @throws Error if limit is reached
 */
export async function checkSocialAccountLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();

  // Check if user has a subscription (single source of truth for onboarding completion)
  const hasSubscription = await hasCompletedOnboarding(userId);

  // During onboarding (before plan selection), allow up to 5 social accounts
  // This matches the "starter" plan limit and allows users to connect accounts before choosing a plan
  if (!hasSubscription) {
    const accountsSnapshot = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('isActive', '==', true)
      .get();
    
    const currentCount = accountsSnapshot.size;
    const onboardingLimit = 5; // Starter plan limit
    
    if (currentCount >= onboardingLimit) {
      throw new Error(
        `Please complete onboarding to connect more accounts. You can connect up to ${onboardingLimit} accounts during setup.`
      );
    }
    return;
  }
  
  // Get effective plan (starter for trial users, actual plan otherwise)
  const plan = await getEffectivePlan(userId);
  
  // After onboarding, enforce plan limits based on the user's effective plan
  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('ownerId', '==', userId)
    .where('isActive', '==', true)
    .get();

  const currentCount = accountsSnapshot.size;
  const limit = PLAN_LIMITS[plan].socialAccounts;

  if (currentCount >= limit) {
    throw new Error(
      `Social account limit reached. Your ${plan} plan allows ${limit} social account${limit === 1 ? '' : 's'}. Please upgrade to connect more accounts.`
    );
  }
}

/**
 * Check if user can create a new workspace
 * @throws Error if limit is reached
 */
export async function checkWorkspaceLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get current count of workspaces owned by user
  const workspacesSnapshot = await adminDb
    .collection('workspaces')
    .where('ownerId', '==', userId)
    .get();

  const currentCount = workspacesSnapshot.size;

  // Get effective plan (starter for trial users, actual plan otherwise)
  const plan = await getEffectivePlan(userId);

  const limit = PLAN_LIMITS[plan].workspaces;

  if (currentCount >= limit) {
    throw new Error(
      `Workspace limit reached. Your ${plan} plan allows ${limit} workspace${limit === 1 ? '' : 's'}. Please upgrade to create more workspaces.`
    );
  }
}

/**
 * Check if user can create a new scheduled post
 * @throws Error if limit is reached
 */
export async function checkScheduledPostLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get effective plan (starter for trial users, actual plan otherwise)
  const plan = await getEffectivePlan(userId);

  const limit = PLAN_LIMITS[plan].scheduledPosts;

  // Unlimited for business and agency plans (only applies to non-trial users)
  if (limit === null) {
    return;
  }

  // Get current count of scheduled/draft posts
  const postsSnapshot = await adminDb
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', 'in', ['scheduled', 'draft'])
    .get();

  const currentCount = postsSnapshot.size;

  if (currentCount >= limit) {
    throw new Error(
      `Scheduled post limit reached. Your ${plan} plan allows ${limit} scheduled post${limit === 1 ? '' : 's'}. Please upgrade for more capacity.`
    );
  }
}

/**
 * Check if user has pay-as-you-go enabled
 */
async function hasPayAsYouGoEnabled(userId: string): Promise<boolean> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  return userData?.payAsYouGoEnabled === true;
}

/**
 * Check if user has sufficient AI credits
 * Trial users get TRIAL_AI_CREDITS regardless of their chosen plan
 * If pay-as-you-go is enabled, allows overage (will be billed at €0.02/credit)
 * @throws Error if insufficient credits and pay-as-you-go is disabled
 */
export async function checkAICredits(userId: string, requiredCredits: number): Promise<void> {
  const adminDb = getAdminDb();

  // Get user's plan and trial status
  const plan = await getEffectivePlan(userId);
  const isTrialing = await isUserTrialing(userId);

  // Get user's credits used and pay-as-you-go status
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const creditsUsed = (userData?.aiCreditsUsed as number) || 0;
  const payAsYouGoEnabled = userData?.payAsYouGoEnabled === true;

  // Trial users get fixed trial credits, non-trial users get their plan's credits
  const totalCredits = isTrialing ? TRIAL_AI_CREDITS : PLAN_LIMITS[plan].aiCredits;
  const creditsRemaining = totalCredits - creditsUsed;

  if (creditsRemaining < requiredCredits) {
    // If pay-as-you-go is enabled, allow usage (will be billed as overage)
    if (payAsYouGoEnabled && !isTrialing) {
      // Allow - overage will be recorded by recordAICreditUsage
      return;
    }

    // Trial users cannot enable pay-as-you-go
    if (isTrialing) {
      throw new Error(
        `Insufficient AI credits. You've used all your trial credits. Please wait for your subscription to activate or upgrade your plan.`
      );
    }

    // Pay-as-you-go not enabled - prompt user to enable it
    throw new Error(
      `Insufficient AI credits. Enable Pay as you go to continue using AI features at €0.02 per credit.`
    );
  }
}

/**
 * Export helper for checking pay-as-you-go status (used by API routes)
 */
export { hasPayAsYouGoEnabled };

