/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 * 
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb } from './firebase-admin';
import { type PlanType } from './plan-limits';

// Legacy plan limits for backward compatibility (deprecated - use PLAN_LIMITS from plan-limits.ts)
const LEGACY_PLAN_LIMITS = {
  socialAccounts: {
    starter: 5,
    growth: 15,
    business: 100,
    agency: 500,
  },
  scheduledPosts: {
    starter: 50,
    growth: 300,
    business: null, // unlimited
    agency: null, // unlimited
  },
  aiCredits: {
    starter: 2500,
    growth: 10000,
    business: 50000,
    agency: 100000,
  },
  workspaces: {
    starter: 1,
    growth: 5,
    business: 50,
    agency: 100,
  },
};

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
 * Check if user can create a new social account
 * @throws Error if limit is reached
 */
export async function checkSocialAccountLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get user's onboarding status
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  
  const onboardingCompleted =
    Boolean(userData?.onboardingCompleted) || Boolean(userData?.paymentMethodCollected);
  
  // During onboarding (before plan selection), allow up to 5 social accounts
  // This matches the "starter" plan limit and allows users to connect accounts before choosing a plan
  if (!onboardingCompleted) {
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
  const limit = LEGACY_PLAN_LIMITS.socialAccounts[plan];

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

  const limit = LEGACY_PLAN_LIMITS.workspaces[plan];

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

  const limit = LEGACY_PLAN_LIMITS.scheduledPosts[plan];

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
 * Check if user has sufficient AI credits
 * Trial users get 300 AI credits regardless of their chosen plan
 * @throws Error if insufficient credits
 */
export async function checkAICredits(userId: string, requiredCredits: number): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get user's plan and trial status
  const plan = await getEffectivePlan(userId);
  const isTrialing = await isUserTrialing(userId);
  
  // Get user's credits used
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const creditsUsed = (userData?.aiCreditsUsed as number) || 0;

  // Trial users get fixed 300 credits, non-trial users get their plan's credits
  const totalCredits = isTrialing ? 300 : LEGACY_PLAN_LIMITS.aiCredits[plan];
  const creditsRemaining = totalCredits - creditsUsed;

  if (creditsRemaining < requiredCredits) {
    const planDisplay = isTrialing ? `${plan} trial` : `${plan} plan`;
    throw new Error(
      `Insufficient AI credits. You need ${requiredCredits} credits but only have ${creditsRemaining} remaining on your ${planDisplay}. Please upgrade or wait for your next billing cycle.`
    );
  }
}

