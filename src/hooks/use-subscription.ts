import { useMemo } from 'react';
import { useSubscriptionContext, useSubscriptionHelpers } from '@/contexts/subscription-context';

// Re-export UserSubscription type for backward compatibility
export type { UserSubscription } from '@/contexts/subscription-context';

/**
 * Hook to access subscription data and helpers.
 * Uses the SubscriptionContext for cached subscription data.
 * Data is fetched once per session and cached for 5 minutes.
 */
export function useSubscription() {
  const { subscription, loading, error, refreshSubscription } = useSubscriptionContext();
  const helpers = useSubscriptionHelpers();

  // Memoized computed values for direct use without function calls
  const subscriptionStatus = useMemo(() => ({
    isActive: subscription?.subscriptionStatus === 'active',
    isTrialing: subscription?.subscriptionStatus === 'trialing',
    // The plans model never locks anyone out: a lapsed plan drops to Free, and
    // `subscriptionStatus` is the old model's field (the migration left
    // `canceled` on users whose old subscription it ended).
    isPastDue: subscription?.billingModel !== 'plans' && subscription?.subscriptionStatus === 'past_due',
    isExpired: subscription?.billingModel !== 'plans' && (
               subscription?.subscriptionStatus === 'canceled' ||
               subscription?.subscriptionStatus === 'incomplete_expired' ||
               subscription?.subscriptionStatus === 'unpaid'),
  }), [subscription?.billingModel, subscription?.subscriptionStatus]);

  return {
    subscription,
    loading,
    error,
    refreshSubscription,
    hasAccess: helpers.hasAccess,
    canCreateWorkspace: helpers.canCreateWorkspace,
    getCurrentPlan: helpers.getCurrentPlan,
    getEffectivePlan: helpers.getEffectivePlan,
    getSubscriptionLimits: helpers.getSubscriptionLimits,
    isActive: helpers.isActive,
    isTrialing: helpers.isTrialing,
    isPastDue: helpers.isPastDue,
    isExpired: helpers.isExpired,
    subscriptionStatus,
  };
}
