/**
 * Plan Limits Configuration
 *
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'free' | 'solo';

export interface PlanLimits {
  socialAccounts: number | null; // null means unlimited
  scheduledPosts: number | null; // null means unlimited
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  free: {
    socialAccounts: 2,
    scheduledPosts: 20,
  },
  solo: {
    socialAccounts: null, // unlimited
    scheduledPosts: null, // unlimited
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.solo;
}
