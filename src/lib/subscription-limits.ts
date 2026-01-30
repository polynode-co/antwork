/**
 * Subscription Limits Utility
 * Client-safe utility for getting subscription limits (doesn't use Admin SDK)
 */

import { PLAN_LIMITS, type PlanType } from './plan-limits';

export type SubscriptionPlan = 'starter' | 'growth' | 'business' | 'agency';

export interface SubscriptionLimits {
  maxWorkspaces: number;
  maxSocialAccounts: number;
  maxScheduledPosts: number | null; // null means unlimited
  maxAICredits: number;
  maxWorkspaceMembers?: number;
  hasAdvancedAnalytics: boolean;
  hasPrioritySupport: boolean;
  hasWhiteLabelReports: boolean;
  hasCustomIntegrations: boolean;
  hasAICampaignGeneration: boolean;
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
  hasAICampaignGeneration: boolean;
}> = {
  starter: {
    maxWorkspaceMembers: 1,
    hasAdvancedAnalytics: false,
    hasPrioritySupport: false,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAICampaignGeneration: false,
  },
  growth: {
    maxWorkspaceMembers: 5,
    hasAdvancedAnalytics: true,
    hasPrioritySupport: true,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: false,
    hasAICampaignGeneration: true,
  },
  business: {
    maxWorkspaceMembers: 15,
    hasAdvancedAnalytics: true,
    hasPrioritySupport: true,
    hasWhiteLabelReports: false,
    hasCustomIntegrations: true,
    hasAICampaignGeneration: true,
  },
  agency: {
    maxWorkspaceMembers: 30,
    hasAdvancedAnalytics: true,
    hasPrioritySupport: true,
    hasWhiteLabelReports: true,
    hasCustomIntegrations: true,
    hasAICampaignGeneration: true,
  },
};

/**
 * Get subscription limits based on plan
 * This is a pure function that can be safely used in client components
 * Numeric limits are imported from the centralized PLAN_LIMITS
 */
export function getSubscriptionLimits(plan: SubscriptionPlan): SubscriptionLimits {
  const limits = PLAN_LIMITS[plan];
  const features = PLAN_FEATURES[plan];
  
  return {
    maxWorkspaces: limits.workspaces,
    maxSocialAccounts: limits.socialAccounts,
    maxScheduledPosts: limits.scheduledPosts,
    maxAICredits: limits.aiCredits,
    ...features,
  };
}

/**
 * Fixed AI credits for trial users regardless of their chosen plan
 */
export const TRIAL_AI_CREDITS = 200;

/**
 * Get effective subscription limits based on plan and trial status
 * Trial users get their chosen plan's limits EXCEPT AI credits, which use TRIAL_AI_CREDITS
 * This is a pure function that can be safely used in client components
 */
export function getEffectiveSubscriptionLimits(
  plan: SubscriptionPlan,
  isTrialing: boolean
): SubscriptionLimits {
  // Get the base limits for the plan
  const planLimits = getSubscriptionLimits(plan);
  
  // Trial users get their chosen plan limits BUT with fixed AI credits
  if (isTrialing) {
    return {
      ...planLimits,
      maxAICredits: TRIAL_AI_CREDITS,
    };
  }
  
  // Non-trial users get their chosen plan limits
  return planLimits;
}