import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { getSubscriptionLimits, SubscriptionLimits } from '@/lib/subscription-limits';

// UserSubscription type - imported from service (types only, no runtime code)
export type UserSubscription = {
  userId: string;
  stripeCustomerId: string;
  subscriptionId: string;
  subscriptionStatus: 'active' | 'canceled' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'trialing' | 'unpaid';
  plan: 'starter' | 'growth' | 'business' | 'agency';
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  trialEnd?: Date;
  cancelAtPeriodEnd?: boolean;
};

export function useSubscription() {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSubscription = useCallback(async () => {
    if (!user) return;

    try {
      setLoading(true);
      setError(null);
      
      // Get Firebase auth token
      const token = await user.getIdToken();
      
      // Call API route instead of directly using SubscriptionService
      const response = await fetch('/api/user/subscription', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to fetch subscription data');
      }

      const userSubscription = await response.json();
      setSubscription(userSubscription);
    } catch (err) {
      console.error('Error loading subscription:', err);
      setError('Failed to load subscription data');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      loadSubscription();
    } else {
      setSubscription(null);
      setLoading(false);
    }
  }, [user, loadSubscription]);

  const refreshSubscription = () => {
    loadSubscription();
  };

  const hasAccess = (feature: keyof SubscriptionLimits): boolean => {
    if (!subscription || subscription.subscriptionStatus !== 'active') {
      return false;
    }

    const limits = getSubscriptionLimits(subscription.plan);
    return limits[feature] === true || (typeof limits[feature] === 'number' && limits[feature] > 0);
  };

  const canCreateWorkspace = (): boolean => {
    // DEVELOPMENT MODE: Allow unlimited workspaces
    return true;
  };

  const canAccessStage = (): boolean => {
    // DEVELOPMENT MODE: Allow access to all stages
    return true;
  };

  const getCurrentPlan = (): UserSubscription['plan'] => {
    return subscription?.plan || 'starter'; // Default to starter plan
  };

  /**
   * Get the effective plan considering trial status
   * During trial, users get starter plan limits regardless of chosen plan
   * After trial ends and payment is confirmed, they get their chosen plan limits
   */
  const getEffectivePlan = (): UserSubscription['plan'] => {
    // If user is in trial, return starter plan (they get starter limits during trial)
    if (subscription?.subscriptionStatus === 'trialing') {
      return 'starter';
    }
    // Otherwise return their actual plan
    return subscription?.plan || 'starter';
  };

  const getSubscriptionLimitsForPlan = (): SubscriptionLimits => {
    // Use effective plan to get limits (starter during trial, actual plan after)
    return getSubscriptionLimits(getEffectivePlan());
  };

  const isActive = (): boolean => {
    return subscription?.subscriptionStatus === 'active';
  };

  const isTrialing = (): boolean => {
    return subscription?.subscriptionStatus === 'trialing';
  };

  const isExpired = (): boolean => {
    return subscription?.subscriptionStatus === 'canceled' || 
           subscription?.subscriptionStatus === 'incomplete_expired' || 
           subscription?.subscriptionStatus === 'unpaid';
  };

  return {
    subscription,
    loading,
    error,
    refreshSubscription,
    hasAccess,
    canCreateWorkspace,
    canAccessStage,
    getCurrentPlan,
    getEffectivePlan,
    getSubscriptionLimits: getSubscriptionLimitsForPlan,
    isActive,
    isTrialing,
    isExpired,
  };
} 