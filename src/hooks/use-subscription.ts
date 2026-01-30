import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { getSubscriptionLimits, SubscriptionLimits, TRIAL_AI_CREDITS } from '@/lib/subscription-limits';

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
      
      // Convert date strings back to Date objects (they're serialized as ISO strings in JSON)
      if (userSubscription) {
        if (userSubscription.currentPeriodStart) {
          userSubscription.currentPeriodStart = new Date(userSubscription.currentPeriodStart);
        }
        if (userSubscription.currentPeriodEnd) {
          userSubscription.currentPeriodEnd = new Date(userSubscription.currentPeriodEnd);
        }
        if (userSubscription.trialEnd) {
          userSubscription.trialEnd = new Date(userSubscription.trialEnd);
        }
      }
      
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

  const hasAccess = (feature: keyof SubscriptionLimits): boolean => {
    // Allow access for active and trialing subscriptions
    if (!subscription || (subscription.subscriptionStatus !== 'active' && subscription.subscriptionStatus !== 'trialing')) {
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
   * Get the effective plan
   * Returns the user's actual chosen plan regardless of trial status
   * (Trial users now get their chosen plan's limits, except AI credits which use TRIAL_AI_CREDITS)
   */
  const getEffectivePlan = (): UserSubscription['plan'] => {
    // Return the user's actual chosen plan (trial users also get their plan's limits, except AI credits)
    return subscription?.plan || 'starter';
  };

  const getSubscriptionLimitsForPlan = (): SubscriptionLimits => {
    // Get limits for the user's actual plan
    const planLimits = getSubscriptionLimits(getEffectivePlan());
    
    // If user is trialing, override AI credits to trial limit
    if (subscription?.subscriptionStatus === 'trialing') {
      return {
        ...planLimits,
        maxAICredits: TRIAL_AI_CREDITS,
      };
    }
    
    return planLimits;
  };

  const isActive = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'active';
  }, [subscription?.subscriptionStatus]);

  const isTrialing = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'trialing';
  }, [subscription?.subscriptionStatus]);

  const isPastDue = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'past_due';
  }, [subscription?.subscriptionStatus]);

  const isExpired = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'canceled' ||
           subscription?.subscriptionStatus === 'incomplete_expired' ||
           subscription?.subscriptionStatus === 'unpaid';
  }, [subscription?.subscriptionStatus]);

  // Computed values for direct use without function calls
  const subscriptionStatus = useMemo(() => ({
    isActive: subscription?.subscriptionStatus === 'active',
    isTrialing: subscription?.subscriptionStatus === 'trialing',
    isPastDue: subscription?.subscriptionStatus === 'past_due',
    isExpired: subscription?.subscriptionStatus === 'canceled' ||
               subscription?.subscriptionStatus === 'incomplete_expired' ||
               subscription?.subscriptionStatus === 'unpaid',
  }), [subscription?.subscriptionStatus]);

  return {
    subscription,
    loading,
    error,
    hasAccess,
    canCreateWorkspace,
    canAccessStage,
    getCurrentPlan,
    getEffectivePlan,
    getSubscriptionLimits: getSubscriptionLimitsForPlan,
    isActive,
    isTrialing,
    isPastDue,
    isExpired,
    subscriptionStatus, // Memoized computed values for use in dependency arrays
  };
} 