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
const SESSION_CACHE_PREFIX = 'antwork_sub_';
const SESSION_CACHE_UID_KEY = 'antwork_sub_uid';

// Parse subscription dates (standalone, used both in hooks and lazy initializers)
function parseSubscriptionDates(data: UserSubscription): UserSubscription {
  return {
    ...data,
    currentPeriodStart: data.currentPeriodStart ? new Date(data.currentPeriodStart) : undefined,
    currentPeriodEnd: data.currentPeriodEnd ? new Date(data.currentPeriodEnd) : undefined,
    trialEnd: data.trialEnd ? new Date(data.trialEnd) : undefined,
  };
}

// sessionStorage helpers (scoped by userId)
function getSessionCache(userId: string): { subscription: UserSubscription; timestamp: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.subscription && typeof parsed.timestamp === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

// Read cache for the last known user (used for synchronous initialization)
function getInitialCache(): { subscription: UserSubscription; timestamp: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const uid = sessionStorage.getItem(SESSION_CACHE_UID_KEY);
    if (!uid) return null;
    return getSessionCache(uid);
  } catch {
    return null;
  }
}

function setSessionCache(userId: string, subscription: UserSubscription): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(SESSION_CACHE_UID_KEY, userId);
    sessionStorage.setItem(
      `${SESSION_CACHE_PREFIX}${userId}`,
      JSON.stringify({ subscription, timestamp: Date.now() })
    );
  } catch {
    // Silently fail if sessionStorage is full or unavailable
  }
}

function clearSessionCache(userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${userId}`);
    sessionStorage.removeItem(SESSION_CACHE_UID_KEY);
  } catch {
    // Silently fail
  }
}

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

  // Synchronous cache hydration: read sessionStorage BEFORE first render
  // This prevents the "Verifying access..." flash on page reload
  const [cachedInit] = useState(() => {
    const cached = getInitialCache();
    if (!cached) return null;
    return {
      subscription: parseSubscriptionDates(cached.subscription),
      timestamp: cached.timestamp,
    };
  });

  const [subscription, setSubscription] = useState<UserSubscription | null>(cachedInit?.subscription ?? null);
  const [loading, setLoading] = useState(!cachedInit);
  const [error, setError] = useState<string | null>(null);
  const [lastFetched, setLastFetched] = useState<number | null>(cachedInit?.timestamp ?? null);

  // Track if initial fetch has completed
  const initialFetchDone = useRef(!!cachedInit);
  // Track the current user ID to detect user changes
  const currentUserIdRef = useRef<string | null>(null);
  // Prevent concurrent fetches
  const fetchingRef = useRef(false);

  // Parse subscription data from API response
  const parseSubscriptionData = useCallback((data: UserSubscription | null): UserSubscription | null => {
    if (!data) return null;
    return parseSubscriptionDates(data);
  }, []);

  // Fetch subscription from API
  const fetchSubscription = useCallback(async (showLoading = true): Promise<void> => {
    if (!user) return;
    if (!user.emailVerified) return; // Don't fetch subscription for unverified users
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

      // Persist to sessionStorage for instant hydration on reload
      if (parsedSubscription && user.uid) {
        setSessionCache(user.uid, parsedSubscription);
      }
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
    const currentUid = user?.uid ?? null;
    const userChanged = currentUid !== currentUserIdRef.current;

    if (userChanged) {
      const previousUserId = currentUserIdRef.current;
      currentUserIdRef.current = currentUid;
      initialFetchDone.current = false;

      if (user) {
        // Check sessionStorage for cached subscription data
        const cached = getSessionCache(user.uid);
        if (cached) {
          // Hydrate from cache instantly — no loading screen
          const parsedCached = parseSubscriptionData(cached.subscription);
          setSubscription(parsedCached);
          setLastFetched(cached.timestamp);
          setLoading(false);
          initialFetchDone.current = true;
          // Validate in background (non-blocking)
          fetchSubscription(false);
        } else {
          // No cache — blocking fetch as before
          fetchSubscription(true);
        }
      } else {
        // User signed out — clear subscription and cached data
        if (previousUserId) {
          clearSessionCache(previousUserId);
        }
        setSubscription(null);
        setLoading(false);
        setError(null);
        setLastFetched(null);
      }
    }
  }, [user, fetchSubscription, parseSubscriptionData]);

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
