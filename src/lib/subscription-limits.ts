/**
 * Subscription Limits Utility
 * Client-safe utility for getting subscription limits (doesn't use Admin SDK)
 */

import { PLAN_LIMITS, type PlanType } from './plan-limits';

export type SubscriptionPlan = 'free' | 'starter' | 'pro' | 'business';

export interface SubscriptionLimits {
  maxSocialAccounts: number;
  maxScheduledPosts: number | null; // null means unlimited
  maxWorkspaceMembers?: number;
  hasAdvancedAnalytics: boolean;
  hasPrioritySupport: boolean;
  hasWhiteLabelReports: boolean;
  hasCustomIntegrations: boolean;
  hasAIContentPlan: boolean;
}

/**
 * Feature flags for each plan (not part of numeric limits)
 */
const PLAN_FEATURES: Record<PlanType, {
  maxWorkspaceMembers: number;
  hasAdvancedAnalytics: boolean;
  hasPrioritySupport: boolean;
  hasWhiteLabelReports: boolean;
  hasCustomIntegrations: boolean;
  hasAIContentPlan: boolean;
}> = {
  free: {
    maxWorkspaceMembers: 1,
    hasAdvancedAnalytics: false,
    hasPrioritySupport: false,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAIContentPlan: false,
  },
  starter: {
    maxWorkspaceMembers: 1,
    hasAdvancedAnalytics: false,
    hasPrioritySupport: false,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAIContentPlan: false,
  },
  pro: {
    maxWorkspaceMembers: 3,
    hasAdvancedAnalytics: true,
    hasPrioritySupport: false,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAIContentPlan: true,
  },
  business: {
    maxWorkspaceMembers: 10,
    hasAdvancedAnalytics: true,
    hasPrioritySupport: true,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAIContentPlan: true,
  },
};

/**
 * Get subscription limits based on plan
 * This is a pure function that can be safely used in client components
 * Numeric limits are imported from the centralized PLAN_LIMITS
 */
export function getSubscriptionLimits(plan: SubscriptionPlan): SubscriptionLimits {
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const features = PLAN_FEATURES[plan] || PLAN_FEATURES.free;

  return {
    maxSocialAccounts: limits.socialAccounts,
    maxScheduledPosts: limits.scheduledPosts,
    ...features,
  };
}
