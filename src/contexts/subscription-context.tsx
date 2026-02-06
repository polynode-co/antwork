'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { getSubscriptionLimits, SubscriptionLimits, TRIAL_AI_CREDITS } from '@/lib/subscription-limits';

// UserSubscription type - same as in use-subscription.ts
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

// Cache configuration
const CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes

interface SubscriptionContextType {
  subscription: UserSubscription | null;
  loading: boolean;
  error: string | null;
  refreshSubscription: () => Promise<void>;
  lastFetched: number | null;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

interface SubscriptionProviderProps {
  children: ReactNode;
}

export function SubscriptionProvider({ children }: SubscriptionProviderProps) {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastFetched, setLastFetched] = useState<number | null>(null);

  // Track if initial fetch has completed
  const initialFetchDone = useRef(false);
  // Track the current user ID to detect user changes
  const currentUserIdRef = useRef<string | null>(null);
  // Prevent concurrent fetches
  const fetchingRef = useRef(false);

  // Parse subscription data from API response
  const parseSubscriptionData = useCallback((data: UserSubscription | null): UserSubscription | null => {
    if (!data) return null;

    return {
      ...data,
      currentPeriodStart: data.currentPeriodStart ? new Date(data.currentPeriodStart) : undefined,
      currentPeriodEnd: data.currentPeriodEnd ? new Date(data.currentPeriodEnd) : undefined,
      trialEnd: data.trialEnd ? new Date(data.trialEnd) : undefined,
    };
  }, []);

  // Fetch subscription from API
  const fetchSubscription = useCallback(async (showLoading = true): Promise<void> => {
    if (!user) return;
    if (fetchingRef.current) return; // Prevent concurrent fetches

    fetchingRef.current = true;

    try {
      if (showLoading) {
        setLoading(true);
      }
      setError(null);

      const token = await user.getIdToken();
      const response = await fetch('/api/user/subscription', {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to fetch subscription data');
      }

      const data = await response.json();
      const parsedSubscription = parseSubscriptionData(data);

      setSubscription(parsedSubscription);
      setLastFetched(Date.now());
      initialFetchDone.current = true;
    } catch (err) {
      console.error('Error loading subscription:', err);
      setError('Failed to load subscription data');
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [user, parseSubscriptionData]);

  // Force refresh subscription (for use after payment)
  const refreshSubscription = useCallback(async (): Promise<void> => {
    await fetchSubscription(true);
  }, [fetchSubscription]);

  // Background refresh (non-blocking, no loading state)
  const backgroundRefresh = useCallback(async (): Promise<void> => {
    await fetchSubscription(false);
  }, [fetchSubscription]);

  // Check if cache is stale
  const isCacheStale = useCallback((): boolean => {
    if (!lastFetched) return true;
    return Date.now() - lastFetched > CACHE_DURATION_MS;
  }, [lastFetched]);

  // Effect: Handle user changes and initial fetch
  useEffect(() => {
    const userChanged = user?.uid !== currentUserIdRef.current;

    if (userChanged) {
      currentUserIdRef.current = user?.uid || null;
      initialFetchDone.current = false;

      if (user) {
        // New user, fetch their subscription
        fetchSubscription(true);
      } else {
        // User signed out, clear subscription
        setSubscription(null);
        setLoading(false);
        setError(null);
        setLastFetched(null);
      }
    }
  }, [user, fetchSubscription]);

  // Effect: Background refresh when cache is stale
  useEffect(() => {
    if (!user || !initialFetchDone.current) return;

    // Check staleness periodically
    const interval = setInterval(() => {
      if (isCacheStale() && !fetchingRef.current) {
        backgroundRefresh();
      }
    }, 60000); // Check every minute

    return () => clearInterval(interval);
  }, [user, isCacheStale, backgroundRefresh]);

  const value: SubscriptionContextType = {
    subscription,
    loading,
    error,
    refreshSubscription,
    lastFetched,
  };

  return (
    <SubscriptionContext.Provider value={value}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscriptionContext() {
  const context = useContext(SubscriptionContext);
  if (context === undefined) {
    throw new Error('useSubscriptionContext must be used within a SubscriptionProvider');
  }
  return context;
}

// Helper hooks for common subscription checks
export function useSubscriptionHelpers() {
  const { subscription } = useSubscriptionContext();

  const hasAccess = useCallback((feature: keyof SubscriptionLimits): boolean => {
    if (!subscription || (subscription.subscriptionStatus !== 'active' && subscription.subscriptionStatus !== 'trialing')) {
      return false;
    }

    const limits = getSubscriptionLimits(subscription.plan);
    return limits[feature] === true || (typeof limits[feature] === 'number' && limits[feature] > 0);
  }, [subscription]);

  const canCreateWorkspace = useCallback((): boolean => {
    // DEVELOPMENT MODE: Allow unlimited workspaces
    return true;
  }, []);

  const canAccessStage = useCallback((): boolean => {
    // DEVELOPMENT MODE: Allow access to all stages
    return true;
  }, []);

  const getCurrentPlan = useCallback((): UserSubscription['plan'] => {
    return subscription?.plan || 'starter';
  }, [subscription?.plan]);

  const getEffectivePlan = useCallback((): UserSubscription['plan'] => {
    return subscription?.plan || 'starter';
  }, [subscription?.plan]);

  const getSubscriptionLimitsForPlan = useCallback((): SubscriptionLimits => {
    const planLimits = getSubscriptionLimits(getEffectivePlan());

    if (subscription?.subscriptionStatus === 'trialing') {
      return {
        ...planLimits,
        maxAICredits: TRIAL_AI_CREDITS,
      };
    }

    return planLimits;
  }, [subscription?.subscriptionStatus, getEffectivePlan]);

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

  const subscriptionStatus = {
    isActive: subscription?.subscriptionStatus === 'active',
    isTrialing: subscription?.subscriptionStatus === 'trialing',
    isPastDue: subscription?.subscriptionStatus === 'past_due',
    isExpired: subscription?.subscriptionStatus === 'canceled' ||
               subscription?.subscriptionStatus === 'incomplete_expired' ||
               subscription?.subscriptionStatus === 'unpaid',
  };

  return {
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
    subscriptionStatus,
  };
}
