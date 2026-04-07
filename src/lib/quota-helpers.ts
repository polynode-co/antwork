/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 * 
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb } from './firebase-admin';
import { type PlanType, getPlanLimits } from './plan-limits';

/**
 * Get effective plan for a user
 * Returns the user's actual plan (trial users now get their chosen plan's limits)
 */
const VALID_PLANS: PlanType[] = ['free', 'solo', 'grow', 'scale'];

async function getEffectivePlan(userId: string): Promise<PlanType> {
  const adminDb = getAdminDb();
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();

  const rawPlan = userData?.plan as string | undefined;
  if (rawPlan && VALID_PLANS.includes(rawPlan as PlanType)) {
    return rawPlan as PlanType;
  }
  return 'free';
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
  const limit = getPlanLimits(plan).socialAccounts;

  if (currentCount >= limit) {
    throw new Error(
      `Social account limit reached. Your ${plan} plan allows ${limit} social account${limit === 1 ? '' : 's'}. Please upgrade to connect more accounts.`
    );
  }
}

/**
 * Resolve the billing cycle start date from user data.
 * Priority: currentPeriodStart (Stripe) > trialStartDate > createdAt > calendar month start
 */
function resolveBillingCycleStart(userData: FirebaseFirestore.DocumentData | undefined): Date {
  // 1. Stripe billing cycle start (most accurate)
  if (userData?.currentPeriodStart) {
    const ts = userData.currentPeriodStart;
    return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  }

  // 2. Trial start date (set when free trial is activated)
  if (userData?.trialStartDate) {
    const ts = userData.trialStartDate;
    return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  }

  // 3. Account creation date
  if (userData?.createdAt) {
    const ts = userData.createdAt;
    return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  }

  // 4. Last resort: start of current calendar month
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/**
 * Check if user can publish a new post (monthly post limit).
 * Counts posts published in the current billing cycle.
 * @throws Error if limit is reached
 */
export async function checkMonthlyPostLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();

  // Get effective plan
  const plan = await getEffectivePlan(userId);

  const limit = getPlanLimits(plan).scheduledPosts;

  // Unlimited for pro and business plans
  if (limit === null) {
    return;
  }

  // Get billing cycle start from user's subscription
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const cycleStart = resolveBillingCycleStart(userData);

  // Count posts published since cycle start
  const postsSnapshot = await adminDb
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', '==', 'published')
    .where('createdAt', '>=', cycleStart)
    .get();

  const currentCount = postsSnapshot.size;

  if (currentCount >= limit) {
    throw new Error(
      `Monthly post limit reached (${currentCount}/${limit}). Upgrade your plan for more posts.`
    );
  }
}

/**
 * Get current monthly post usage for a user.
 * Returns { current, limit } where limit is null for unlimited.
 */
export async function getMonthlyPostUsage(userId: string): Promise<{ current: number; limit: number | null }> {
  const adminDb = getAdminDb();

  const plan = await getEffectivePlan(userId);
  const limit = getPlanLimits(plan).scheduledPosts;

  // Get billing cycle start
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const cycleStart = resolveBillingCycleStart(userData);

  const postsSnapshot = await adminDb
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', '==', 'published')
    .where('createdAt', '>=', cycleStart)
    .get();

  return { current: postsSnapshot.size, limit };
}

/**
 * Check if user can generate a new image (monthly image generation limit).
 * Counts AI-generated images in the current billing cycle.
 * @throws Error if limit is reached
 */
export async function checkImageGenerationLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();

  const plan = await getEffectivePlan(userId);
  const limit = getPlanLimits(plan).imageGenerations;

  if (limit === null) {
    return;
  }

  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const cycleStart = resolveBillingCycleStart(userData);

  // Count AI-generated images (source: "ai") since cycle start
  const mediaSnapshot = await adminDb
    .collection('media')
    .where('ownerId', '==', userId)
    .where('source', '==', 'ai')
    .where('uploadedAt', '>=', cycleStart)
    .get();

  const currentCount = mediaSnapshot.size;

  if (currentCount >= limit) {
    throw new Error(
      `Monthly image generation limit reached (${currentCount}/${limit}). Upgrade your plan for more AI-generated images.`
    );
  }
}

/**
 * Get current image generation usage for a user.
 * Returns { current, limit } where limit is null for unlimited.
 */
export async function getImageGenerationUsage(userId: string): Promise<{ current: number; limit: number | null }> {
  const adminDb = getAdminDb();

  const plan = await getEffectivePlan(userId);
  const limit = getPlanLimits(plan).imageGenerations;

  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const cycleStart = resolveBillingCycleStart(userData);

  const mediaSnapshot = await adminDb
    .collection('media')
    .where('ownerId', '==', userId)
    .where('source', '==', 'ai')
    .where('uploadedAt', '>=', cycleStart)
    .get();

  return { current: mediaSnapshot.size, limit };
}
