'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import { apiResponseError, reportClientFailure, retryNetworkOnce } from '@/lib/client-failure';
import { startBackgroundPoller, type PollOutcome } from '@/lib/background-poller';
import { reportHandledError } from '@/lib/error-reporting';
import { useAuth } from '@/components/auth/auth-context';
import { getSubscriptionLimits, SubscriptionLimits } from '@/lib/subscription-limits';
import type { PlansSummary } from '@/lib/billing/plans-summary';

// UserSubscription type - same as in use-subscription.ts
export type UserSubscription = {
  /**
   * Which pricing world this user is in. Resolved server-side in
   * `/api/user/subscription`; absent means legacy.
   *
   * The client needs it so the connect buttons can state what the NEXT account
   * costs BEFORE an OAuth flow starts. Learning the price afterwards, on a card
   * form, having already authorised with the platform, reads as a bait and
   * switch whatever the number is.
   */
  billingModel?: 'legacy' | 'usage' | 'plans';
  /** Free/Pro plans only (`getPlansSummary`); `null` or absent otherwise. */
  plans?: PlansSummary | null;
  /**
   * The deployment runs with billing off (`ANTWORK_BILLING_OFF`,
   * `billing-off.ts`): every user is the unlimited comp, and nothing about
   * plans, invoices or checkout is shown.
   */
  billingOff?: boolean;
  /**
   * Connected accounts included before per-account billing starts, for THIS
   * user. `null` is unlimited (a comped or partner account); absent means the
   * response predates the field and the caller falls back to the default.
   *
   * Sent by the server rather than read from `FREE_ACCOUNT_ALLOWANCE` here,
   * because a client constant cannot know about a comp and would price an
   * account the server is about to give away.
   */
  accountAllowance?: number | null;
  /**
   * Whether a per-account subscription already exists — which is to say,
   * whether there is a card on file.
   *
   * NOT the same question as "does the next account cost money". The account
   * picker conflated them and told a subscribed user "Continue to payment"
   * before connecting four accounts with no payment step at all: past the
   * allowance WITH a card, `resolveSelectionBilling` adds the seats and
   * prorates onto the existing subscription, and Stripe never appears. The
   * price is real either way; only the button's promise was wrong.
   */
  hasAccountSubscription?: boolean;
  userId: string;
  stripeCustomerId: string;
  subscriptionId: string;
  subscriptionStatus: 'active' | 'canceled' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'trialing' | 'unpaid';
  plan: 'free' | 'pro';
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  trialEnd?: Date;
  cancelAtPeriodEnd?: boolean;
  /** Old model, while `past_due`: when the grace started (`billing/past-due.ts`), as JSON sends it. */
  subscriptionPastDueSince?: string;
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
    // error-reporting: log-only — an unreadable session cache behaves exactly
    // like a cache miss.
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
    // error-reporting: log-only — cache miss, same as above.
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
    // error-reporting: log-only — sessionStorage full or unavailable; the next
    // read simply misses.
  }
}

function clearSessionCache(userId: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(`${SESSION_CACHE_PREFIX}${userId}`);
    sessionStorage.removeItem(SESSION_CACHE_UID_KEY);
  } catch {
    // error-reporting: log-only — clearing a cache that is already unreadable.
  }
}

interface SubscriptionContextType {
  subscription: UserSubscription | null;
  loading: boolean;
  error: string | null;
  /** Reads the subscription again and answers the copy held afterwards. */
  refreshSubscription: () => Promise<UserSubscription | null>;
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

  const [subscription, setSubscriptionState] = useState<UserSubscription | null>(cachedInit?.subscription ?? null);
  // Mirror of `subscription`, so a refresh can answer what it read.
  const subscriptionRef = useRef(subscription);
  const setSubscription = useCallback((next: UserSubscription | null) => {
    subscriptionRef.current = next;
    setSubscriptionState(next);
  }, []);
  const [loading, setLoading] = useState(!cachedInit);
  const [error, setError] = useState<string | null>(null);
  const [lastFetched, setLastFetched] = useState<number | null>(cachedInit?.timestamp ?? null);

  // Track if initial fetch has completed
  const initialFetchDone = useRef(!!cachedInit);
  // Track the current user ID to detect user changes
  const currentUserIdRef = useRef<string | null>(null);
  // Prevent concurrent fetches
  const fetchingRef = useRef(false);
  // The fetch in flight, so a forced refresh can wait for it and then read
  // again instead of being skipped by the guard above.
  const inFlightRef = useRef<Promise<PollOutcome> | null>(null);
  // Stable ref for user to avoid recreating fetchSubscription on every user ref change
  const userRef = useRef(user);
  userRef.current = user;
  // Ref mirror of lastFetched for the interval to read without causing effect re-runs
  const lastFetchedRef = useRef(lastFetched);
  lastFetchedRef.current = lastFetched;
  // Consecutive failed fetches. Only the first of a streak is reported: a tab
  // left open on a sleeping laptop used to file one failure a minute for an hour.
  const failureStreakRef = useRef(0);

  // Fetch subscription from API — stable callback (no deps on user)
  const fetchSubscriptionOnce = useCallback(async (showLoading = true): Promise<PollOutcome> => {
    const currentUser = userRef.current;
    if (!currentUser) return 'skipped';
    // Allow OAuth users (Google, GitHub) even if emailVerified is false
    const isOAuthUser = currentUser.providerData.some(
      (p) => p.providerId === 'google.com' || p.providerId === 'github.com'
    );
    if (!currentUser.emailVerified && !isOAuthUser) return 'skipped';
    if (fetchingRef.current) return 'skipped'; // Prevent concurrent fetches

    fetchingRef.current = true;

    try {
      if (showLoading) {
        setLoading(true);
      }
      setError(null);

      // This gates every paid feature, so one dropped request gets a second
      // try before the page shows an error and the failure is counted.
      const response = await retryNetworkOnce(async () => {
        const token = await currentUser.getIdToken();
        return fetch('/api/user/subscription', {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });
      });

      if (!response.ok) {
        // The server's verdict, so `reportClientFailure` counts it by status
        // (the route already filed any defect of its own) instead of filing a
        // stackless "Failed to fetch subscription data".
        throw await apiResponseError(response, 'Failed to fetch subscription data');
      }

      const data = await response.json();
      const parsedSubscription = data ? parseSubscriptionDates(data) : null;

      setSubscription(parsedSubscription);
      setLastFetched(Date.now());
      initialFetchDone.current = true;

      // Persist to sessionStorage for instant hydration on reload
      if (parsedSubscription && currentUser.uid) {
        setSessionCache(currentUser.uid, parsedSubscription);
      }
      failureStreakRef.current = 0;
      return 'ok';
    } catch (err) {
      // The UI shows "Failed to load subscription data", which tells the user
      // something broke but tells us nothing about what — and this gates every
      // paid feature in the app.
      if (failureStreakRef.current === 0) {
        reportClientFailure(err, 'subscription_context.load');
      }
      failureStreakRef.current += 1;
      setError('Failed to load subscription data');
      return 'failed';
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [setSubscription]); // Stable — reads user from ref

  const fetchSubscription = useCallback(
    (showLoading = true): Promise<PollOutcome> => {
      const run = fetchSubscriptionOnce(showLoading);
      inFlightRef.current = run;
      void run.finally(() => {
        if (inFlightRef.current === run) inFlightRef.current = null;
      });
      return run;
    },
    [fetchSubscriptionOnce]
  );

  // Force refresh subscription (for use after payment). A fetch already in
  // flight started before whatever the caller just changed (the plan page
  // syncs from Stripe, then refreshes), so its answer may be stale: wait for
  // it, then read again. Skipping here left the page on the old plan after
  // Checkout until a reload.
  const refreshSubscription = useCallback(async (): Promise<UserSubscription | null> => {
    if (inFlightRef.current) {
      await inFlightRef.current.catch(
        // error-reporting: log-only — that fetch reports its own failure; this
        // only waits for it before reading again.
        () => undefined
      );
    }
    await fetchSubscription(false);
    return subscriptionRef.current;
  }, [fetchSubscription]);

  // Track user UID to react only to actual user changes (not ref changes)
  const userId = user?.uid ?? null;

  // Effect: Handle user changes and initial fetch
  useEffect(() => {
    const userChanged = userId !== currentUserIdRef.current;

    if (userChanged) {
      const previousUserId = currentUserIdRef.current;
      currentUserIdRef.current = userId;
      initialFetchDone.current = false;

      if (userId) {
        // Check sessionStorage for cached subscription data
        const cached = getSessionCache(userId);
        if (cached) {
          // Hydrate from cache instantly — no loading screen
          const parsedCached = parseSubscriptionDates(cached.subscription);
          setSubscription(parsedCached);
          setLastFetched(cached.timestamp);
          setLoading(false);
          initialFetchDone.current = true;
          // Only revalidate in the background if the cache is stale.
          // The interval below also enforces this — no need to refetch on every reload.
          const isStale = Date.now() - cached.timestamp > CACHE_DURATION_MS;
          if (isStale) {
            fetchSubscription(false);
          }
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
  }, [userId, fetchSubscription, setSubscription]);

  // Effect: Background refresh when cache is stale (60s check, 5 min staleness).
  // Paused while the tab is hidden or offline, backs off on failure, and runs
  // once straight away when the user comes back.
  useEffect(() => {
    if (!userId || !initialFetchDone.current) return;

    const poller = startBackgroundPoller({
      intervalMs: 60_000,
      maxIntervalMs: 15 * 60_000,
      run: async () => {
        if (fetchingRef.current) return 'skipped';
        const lf = lastFetchedRef.current;
        const isStale = !lf || Date.now() - lf > CACHE_DURATION_MS;
        return isStale ? fetchSubscription(false) : 'skipped';
      },
    });

    return () => poller.stop();
  }, [userId, fetchSubscription]);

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
    const value = limits[feature];
    if (value === null) return true; // null means unlimited
    return typeof value === 'number' ? value > 0 : false;
  }, [subscription]);

  const canCreateWorkspace = useCallback((): boolean => {
    // DEVELOPMENT MODE: Allow unlimited workspaces
    return true;
  }, []);

  const getCurrentPlan = useCallback((): UserSubscription['plan'] => {
    return subscription?.plan || 'free';
  }, [subscription?.plan]);

  const getEffectivePlan = useCallback((): UserSubscription['plan'] => {
    return subscription?.plan || 'free';
  }, [subscription?.plan]);

  const getSubscriptionLimitsForPlan = useCallback((): SubscriptionLimits => {
    return getSubscriptionLimits(getEffectivePlan());
  }, [getEffectivePlan]);

  const isActive = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'active';
  }, [subscription?.subscriptionStatus]);

  const isTrialing = useCallback((): boolean => {
    return subscription?.subscriptionStatus === 'trialing';
  }, [subscription?.subscriptionStatus]);

  const isPastDue = useCallback((): boolean => {
    return subscription?.billingModel !== 'plans' && subscription?.subscriptionStatus === 'past_due';
  }, [subscription?.billingModel, subscription?.subscriptionStatus]);

  const isExpired = useCallback((): boolean => {
    return subscription?.billingModel !== 'plans' && (
           subscription?.subscriptionStatus === 'canceled' ||
           subscription?.subscriptionStatus === 'incomplete_expired' ||
           subscription?.subscriptionStatus === 'unpaid');
  }, [subscription?.billingModel, subscription?.subscriptionStatus]);

  const subscriptionStatus = {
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
  };

  return {
    hasAccess,
    canCreateWorkspace,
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
