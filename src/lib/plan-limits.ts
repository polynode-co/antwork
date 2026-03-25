/**
 * Plan Limits Configuration
 *
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'starter' | 'pro' | 'business';

export interface PlanLimits {
  socialAccounts: number;
  scheduledPosts: number | null; // null means unlimited
  aiCredits: number;
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  starter: {
    socialAccounts: 5,
    scheduledPosts: 100,
    aiCredits: 300,
  },
  pro: {
    socialAccounts: 15,
    scheduledPosts: null, // unlimited
    aiCredits: 1000,
  },
  business: {
    socialAccounts: 50,
    scheduledPosts: null, // unlimited
    aiCredits: 5000,
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.starter;
}
