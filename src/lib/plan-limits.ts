/**
 * Plan Limits Configuration
 * 
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'free' | 'starter' | 'growth' | 'business' | 'agency';

export interface PlanLimits {
  socialAccounts: number;
  scheduledPosts: number | null; // null means unlimited
  aiCredits: number;
  workspaces: number;
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  free: {
    socialAccounts: 0,
    scheduledPosts: 0,
    aiCredits: 0,
    workspaces: 1,
  },
  starter: {
    socialAccounts: 5,
    scheduledPosts: 50,
    aiCredits: 2500,
    workspaces: 1,
  },
  growth: {
    socialAccounts: 15,
    scheduledPosts: 300,
    aiCredits: 10000,
    workspaces: 5,
  },
  business: {
    socialAccounts: 100,
    scheduledPosts: null, // unlimited
    aiCredits: 50000,
    workspaces: 50,
  },
  agency: {
    socialAccounts: 500,
    scheduledPosts: null, // unlimited
    aiCredits: 100000,
    workspaces: 100,
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.free;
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

