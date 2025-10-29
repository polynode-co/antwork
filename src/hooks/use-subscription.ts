import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { SubscriptionService, UserSubscription, SubscriptionLimits } from '@/services/subscription-service';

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
      const userSubscription = await SubscriptionService.getUserSubscription(user.uid);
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

    const limits = SubscriptionService.getSubscriptionLimits(subscription.plan);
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

  const getSubscriptionLimits = (): SubscriptionLimits => {
    return SubscriptionService.getSubscriptionLimits(getCurrentPlan());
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
    getSubscriptionLimits,
    isActive,
    isTrialing,
    isExpired,
  };
} 