/**
 * Plan Limits Configuration
 * 
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'starter' | 'growth' | 'business' | 'agency';

export interface PlanLimits {
  socialAccounts: number;
  scheduledPosts: number | null; // null means unlimited
  aiCredits: number;
  workspaces: number;
  knowledgeBaseSyncsPerWorkspace: number; // Number of syncs allowed per workspace per month
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  starter: {
    socialAccounts: 5,
    scheduledPosts: 50,
    aiCredits: 200, // ~200 AI-generated posts per month
    workspaces: 1,
    knowledgeBaseSyncsPerWorkspace: 1, // 1 sync per workspace per month
  },
  growth: {
    socialAccounts: 15,
    scheduledPosts: 300,
    aiCredits: 600, // ~600 AI-generated posts per month
    workspaces: 5,
    knowledgeBaseSyncsPerWorkspace: 1, // 1 sync per workspace per month
  },
  business: {
    socialAccounts: 100,
    scheduledPosts: null, // unlimited
    aiCredits: 3000, // ~3,000 AI-generated posts per month
    workspaces: 50,
    knowledgeBaseSyncsPerWorkspace: 1, // 1 sync per workspace per month
  },
  agency: {
    socialAccounts: 500,
    scheduledPosts: null, // unlimited
    aiCredits: 8000, // ~8,000 AI-generated posts per month
    workspaces: 100,
    knowledgeBaseSyncsPerWorkspace: 1, // 1 sync per workspace per month
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.starter;
}

/**
 * Check if a plan has a specific limit
 */
export function hasLimit(plan: PlanType, limitType: keyof PlanLimits): boolean {
  const limits = getPlanLimits(plan);
  const limit = limits[limitType];
  return limit !== null && limit > 0;
}

/**
 * Check if usage is within limits
 */
export function isWithinLimit(
  plan: PlanType,
  limitType: keyof PlanLimits,
  currentUsage: number
): boolean {
  const limits = getPlanLimits(plan);
  const limit = limits[limitType];
  
  // Unlimited
  if (limit === null) {
    return true;
  }
  
  // Check if within limit
  return currentUsage < limit;
}

/**
 * Get usage percentage for a specific limit
 */
export function getUsagePercentage(
  plan: PlanType,
  limitType: keyof PlanLimits,
  currentUsage: number
): number {
  const limits = getPlanLimits(plan);
  const limit = limits[limitType];
  
  // Unlimited returns 0%
  if (limit === null) {
    return 0;
  }
  
  // Calculate percentage
  return Math.min((currentUsage / limit) * 100, 100);
}

