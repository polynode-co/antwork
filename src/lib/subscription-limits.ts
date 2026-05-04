/**
 * Subscription Limits Utility
 * Client-safe utility for getting subscription limits (doesn't use Admin SDK)
 *
 * Only includes limits that are:
 * 1. Displayed on the pricing page
 * 2. Actually enforced in the backend
 */

import { PLAN_LIMITS, type PlanType } from './plan-limits';

export type SubscriptionPlan = PlanType;

export interface SubscriptionLimits {
  maxSocialAccounts: number | null; // null means unlimited
  maxScheduledPosts: number | null; // null means unlimited
}

/**
 * Get subscription limits based on plan
 * This is a pure function that can be safely used in client components
 * Numeric limits are imported from the centralized PLAN_LIMITS
 */
export function getSubscriptionLimits(plan: SubscriptionPlan): SubscriptionLimits {
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;

  return {
    maxSocialAccounts: limits.socialAccounts,
    maxScheduledPosts: limits.scheduledPosts,
  };
}
