/**
 * Plan Limits Configuration
 * 
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

export type PlanType = 'starter' | 'growth' | 'business' | 'agency';

export interface PlanLimits {
  socialAccounts: number;
  scheduledPosts: number | null; // null means unlimited
  aiCredits: number;
  workspaces: number;
}

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  starter: {
    socialAccounts: 5,
    scheduledPosts: 50,
    aiCredits: 200, // ~200 AI-generated posts per month
    workspaces: 1,
  },
  growth: {
    socialAccounts: 15,
    scheduledPosts: 300,
    aiCredits: 600, // ~600 AI-generated posts per month
    workspaces: 5,
  },
  business: {
    socialAccounts: 100,
    scheduledPosts: null, // unlimited
    aiCredits: 3000, // ~3,000 AI-generated posts per month
    workspaces: 50,
  },
  agency: {
    socialAccounts: 500,
    scheduledPosts: null, // unlimited
    aiCredits: 8000, // ~8,000 AI-generated posts per month
    workspaces: 100,
  },
};

/**
 * Get plan limits for a specific plan
 */
export function getPlanLimits(plan: PlanType): PlanLimits {
  return PLAN_LIMITS[plan] || PLAN_LIMITS.starter;
}

