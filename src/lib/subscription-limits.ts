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
  hasAICampaignGeneration: boolean;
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
        maxAICredits: 600,
        maxWorkspaceMembers: 5,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: false,
        hasAICampaignGeneration: true,
      };
    case 'business':
      return {
        maxWorkspaces: 15,
        maxSocialAccounts: 100,
        maxScheduledPosts: null, // unlimited
        maxAICredits: 3000,
        maxWorkspaceMembers: 15,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: true,
        hasAICampaignGeneration: true,
      };
    case 'agency':
      return {
        maxWorkspaces: 100,
        maxSocialAccounts: 500,
        maxScheduledPosts: null, // unlimited
        maxAICredits: 8000,
        maxWorkspaceMembers: 30,
        hasAdvancedAnalytics: true,
        hasPrioritySupport: true,
        hasWhiteLabelReports: true,
        hasCustomIntegrations: true,
        hasAICampaignGeneration: true,
      };
    case 'starter':
    default:
      return {
        maxWorkspaces: 1,
        maxSocialAccounts: 5,
        maxScheduledPosts: 50,
        maxAICredits: 200,
        hasAdvancedAnalytics: false,
        hasPrioritySupport: false,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: false,
        hasAICampaignGeneration: false,
      };
  }
}

/**
 * Fixed AI credits for trial users regardless of their chosen plan
 */
export const TRIAL_AI_CREDITS = 300;

/**
 * Get effective subscription limits based on plan and trial status
 * Trial users get their chosen plan's limits EXCEPT AI credits, which are fixed at 300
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