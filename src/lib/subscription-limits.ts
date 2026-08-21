/**
 * Subscription Limits Utility
 * Client-safe utility for getting subscription limits (doesn't use Admin SDK)
 *
 * Only includes limits that are:
 * 1. Displayed on the pricing page
 * 2. Actually enforced in the backend
 */

import { getPlanLimits, type PlanType } from './plan-limits';

export type SubscriptionPlan = PlanType;

export interface SubscriptionLimits {
  maxSocialAccounts: number | null; // null means unlimited
  maxPostsPerCycle: number | null; // null means unlimited
}

/**
 * Get subscription limits based on plan
 * This is a pure function that can be safely used in client components
 * Numeric limits are imported from the centralized PLAN_LIMITS
 */
export function getSubscriptionLimits(plan: SubscriptionPlan): SubscriptionLimits {
  // Resolved through getPlanLimits rather than indexed directly. A raw index
  // misses the legacy plan names still on live documents: `starter` indexes to
  // undefined and fell back to free here, while getPlanLimits maps it to pro. The
  // UI was showing free allowances to legacy paid users.
  const limits = getPlanLimits(plan);

  return {
    maxSocialAccounts: limits.socialAccounts,
    maxPostsPerCycle: limits.postsPerCycle,
  };
}
