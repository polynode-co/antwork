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
  maxIndexedPages: number; // Maximum pages that can be indexed in Vertex AI datastore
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
        maxIndexedPages: 500, // Growth plan: 500 pages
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
        maxIndexedPages: 2500, // Business plan: 2,500 pages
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
        maxIndexedPages: 10000, // Agency plan: 10,000+ pages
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
        maxIndexedPages: 100, // Starter plan: 100 pages
        hasAdvancedAnalytics: false,
        hasPrioritySupport: false,
        hasWhiteLabelReports: false,
        hasCustomIntegrations: false,
      };
  }
}

/**
 * Get page limit for trial users
 * Trial users get a limited number of pages (20 as per requirements)
 */
export function getTrialPageLimit(): number {
  return 20; // Trial: 20 pages
}


