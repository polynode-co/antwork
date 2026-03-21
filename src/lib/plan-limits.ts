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
    aiCredits: 200, // ~200 AI-generated posts per month
  },
  pro: {
    socialAccounts: 20,
    scheduledPosts: null, // unlimited
    aiCredits: 800, // ~800 AI-generated posts per month
  },
  business: {
    socialAccounts: 75,
    scheduledPosts: null, // unlimited
    aiCredits: 3000, // ~3,000 AI-generated posts per month
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.starter;
}

