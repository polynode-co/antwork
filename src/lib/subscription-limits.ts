/**
 * Subscription Limits Utility
 * Client-safe utility for getting subscription limits (doesn't use Admin SDK)
 */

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
}

/**
 * Get subscription limits based on plan
 * This is a pure function that can be safely used in client components
 */
export function getSubscriptionLimits(plan: SubscriptionPlan): SubscriptionLimits {
  switch (plan) {
    case 'growth':
      return {
        maxWorkspaces: 5,
        maxSocialAccounts: 15,
        maxScheduledPosts: 300,
        maxAICredits: 10000,
        maxWorkspaceMembers: 5,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: false,
      };
    case 'business':
      return {
        maxWorkspaces: 50,
        maxSocialAccounts: 100,
        maxScheduledPosts: null, // unlimited
        maxAICredits: 50000,
        maxWorkspaceMembers: 20,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: true,
      };
    case 'agency':
      return {
        maxWorkspaces: 100,
        maxSocialAccounts: 500,
        maxScheduledPosts: null, // unlimited
        maxAICredits: 100000,
        maxWorkspaceMembers: 20,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: true,
        hasCustomIntegrations: true,
      };
    case 'starter':
    default:
      return {
        maxWorkspaces: 1,
        maxSocialAccounts: 5,
        maxScheduledPosts: 50,
        maxAICredits: 2500,
        hasAdvancedAnalytics: false,
        hasPrioritySupport: false,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: false,
      };
  }
}

/**
 * Get effective subscription limits based on plan and trial status
 * Trial users always get starter plan limits regardless of their chosen plan
 * This is a pure function that can be safely used in client components
 */
export function getEffectiveSubscriptionLimits(
  plan: SubscriptionPlan,
  isTrialing: boolean
): SubscriptionLimits {
  // Trial users always get starter plan limits
  if (isTrialing) {
    return getSubscriptionLimits('starter');
  }
  
  // Non-trial users get their chosen plan limits
  return getSubscriptionLimits(plan);
}