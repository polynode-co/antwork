/**
 * Quota Helper Functions
 * Centralized functions for checking and enforcing quota limits
 * 
 * NOTE: This file uses Firebase Admin SDK and must only be used server-side
 */

import { getAdminDb, admin } from './firebase-admin';
import { getPlanLimits, type PlanType } from './plan-limits';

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

type QuotaType = keyof typeof LEGACY_PLAN_LIMITS;

/**
 * Check if user can create a new social account
 * @throws Error if limit is reached
 */
export async function checkSocialAccountLimit(userId: string): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get user's plan and onboarding status
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const plan = (userData?.plan as PlanType) || 'starter'; // Default to starter plan
  
  // Note: When in trial, use the actual plan they're trialing (e.g., 'growth' for Growth trial)
  // The plan field in the user document should already be set correctly by the webhook
  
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
  
  // After onboarding, enforce plan limits based on the user's actual plan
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

  // Get user's plan
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const plan = (userData?.plan as PlanType) || 'starter'; // Default to starter plan

  // Note: When in trial, use the actual plan they're trialing (e.g., 'growth' for Growth trial)
  // The plan field in the user document should already be set correctly by the webhook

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
  
  // Get user's plan
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const plan = (userData?.plan as PlanType) || 'starter'; // Default to starter plan

  // Note: When in trial, use the actual plan they're trialing (e.g., 'growth' for Growth trial)
  // The plan field in the user document should already be set correctly by the webhook

  const limit = LEGACY_PLAN_LIMITS.scheduledPosts[plan];

  // Unlimited for business and agency plans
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
 * @throws Error if insufficient credits
 */
export async function checkAICredits(userId: string, requiredCredits: number): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get user's plan and credits used
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const plan = (userData?.plan as PlanType) || 'starter'; // Default to starter plan
  
  // Note: When in trial, use the actual plan they're trialing (e.g., 'growth' for Growth trial)
  // The plan field in the user document should already be set correctly by the webhook
  
  const creditsUsed = (userData?.aiCreditsUsed as number) || 0;

  const totalCredits = LEGACY_PLAN_LIMITS.aiCredits[plan];
  const creditsRemaining = totalCredits - creditsUsed;

  if (creditsRemaining < requiredCredits) {
    throw new Error(
      `Insufficient AI credits. You need ${requiredCredits} credits but only have ${creditsRemaining} remaining on your ${plan} plan. Please upgrade or wait for your next billing cycle.`
    );
  }
}

/**
 * Get limit for a specific quota type and plan
 */
export function getLimit(quotaType: QuotaType, plan: PlanType): number | null {
  return LEGACY_PLAN_LIMITS[quotaType][plan];
}

/**
 * Check if workspace can perform a knowledge base sync
 * @param userId - User ID who owns the workspace
 * @param workspaceId - Workspace ID to check sync quota for
 * @throws Error if sync quota is exceeded
 */
export async function checkKnowledgeBaseSyncQuota(
  userId: string,
  workspaceId: string
): Promise<void> {
  const adminDb = getAdminDb();
  
  // Get user's plan
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  const plan = (userData?.plan as PlanType) || 'starter';
  
  // Get plan limits
  const limits = getPlanLimits(plan);
  const syncLimit = limits.knowledgeBaseSyncsPerWorkspace;
  
  // Get workspace document
  const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
  
  if (!workspaceDoc.exists) {
    throw new Error('Workspace not found');
  }
  
  // Verify user owns the workspace
  const workspaceData = workspaceDoc.data();
  if (workspaceData?.ownerId !== userId) {
    throw new Error('Unauthorized: You do not own this workspace');
  }
  
  // Get current sync count for this workspace this month
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  
  // Check if sync tracking exists and is for current month
  const syncTracking = workspaceData?.knowledgeBaseSyncTracking;
  const syncCount = syncTracking?.month === currentMonth 
    ? (syncTracking?.count as number) || 0 
    : 0;
  
  // Check if quota is exceeded
  if (syncCount >= syncLimit) {
    throw new Error(
      `Knowledge base sync limit reached. Your ${plan} plan allows ${syncLimit} sync${syncLimit === 1 ? '' : 's'} per workspace per month. Please wait for your next billing cycle or upgrade your plan.`
    );
  }
}

/**
 * Record a knowledge base sync for a workspace
 * @param workspaceId - Workspace ID to record sync for
 */
export async function recordKnowledgeBaseSync(workspaceId: string): Promise<void> {
  const adminDb = getAdminDb();
  
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();
  
  if (!workspaceDoc.exists) {
    throw new Error('Workspace not found');
  }
  
  const workspaceData = workspaceDoc.data();
  const syncTracking = workspaceData?.knowledgeBaseSyncTracking;
  
  // If tracking exists and is for current month, increment count
  // Otherwise, reset to 1 for new month
  if (syncTracking?.month === currentMonth) {
    await workspaceRef.update({
      'knowledgeBaseSyncTracking.count': admin.firestore.FieldValue.increment(1),
      'knowledgeBaseSyncTracking.lastSyncAt': admin.firestore.FieldValue.serverTimestamp(),
    });
  } else {
    await workspaceRef.update({
      knowledgeBaseSyncTracking: {
        month: currentMonth,
        count: 1,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      },
    });
  }
}

/**
 * Get user's plan
 */
export async function getUserPlan(userId: string): Promise<PlanType> {
  const adminDb = getAdminDb();
  
  const userDoc = await adminDb.collection('users').doc(userId).get();
  const userData = userDoc.data();
  return (userData?.plan as PlanType) || 'starter'; // Default to starter plan
}

