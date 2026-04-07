/**
 * Plan Limits Configuration
 *
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'free' | 'solo' | 'grow' | 'scale';

export interface PlanLimits {
  socialAccounts: number;
  scheduledPosts: number | null; // null means unlimited
  imageGenerations: number | null; // null means unlimited
  videoGenerations: number | null; // null means unlimited (Veo 3.1 Lite)
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  free: {
    socialAccounts: 2,
    scheduledPosts: 20,
    imageGenerations: 5,
    videoGenerations: 0,
  },
  solo: {
    socialAccounts: 5,
    scheduledPosts: 100,
    imageGenerations: 50,
    videoGenerations: 5,
  },
  grow: {
    socialAccounts: 15,
    scheduledPosts: null, // unlimited
    imageGenerations: 200,
    videoGenerations: 20,
  },
  scale: {
    socialAccounts: 50,
    scheduledPosts: null, // unlimited
    imageGenerations: 500,
    videoGenerations: 50,
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.solo;
}
