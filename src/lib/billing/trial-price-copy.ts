'use client';

import { useEffect, useState } from 'react';
import { whenPostHogReady } from '@/lib/posthog-ready';
import { planPrice, type PlanCurrency } from '@/lib/billing/currency';
import type { PaidPlan } from '@/lib/billing/entitlements';

/**
 * The trial banner and Plan & billing quote money instead of a bare percent:
 * the banner names the plan's monthly price on its button and what stops on
 * Free; the billing page says what yearly saves, per plan. Behind this PostHog
 * flag so the effect is measured; off (or PostHog not loaded) is the copy
 * from before.
 */
export const TRIAL_PRICE_COPY_FLAG = 'trial-price-copy';

/** On for `true` (a boolean rollout) or `test` (an experiment's variant). */
export function trialPriceCopyOn(value: string | boolean | undefined | null): boolean {
  return value === true || value === 'test';
}

/** The flag for this browser's person, false until PostHog has answered. */
export function useTrialPriceCopy(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let stopFlags: (() => void) | undefined;
    const stopWaiting = whenPostHogReady((posthog) => {
      // `onFeatureFlags` runs now when the flags are already loaded, and again on a reload.
      stopFlags = posthog.onFeatureFlags(() => setOn(trialPriceCopyOn(posthog.getFeatureFlag(TRIAL_PRICE_COPY_FLAG))));
    });
    return () => {
      stopWaiting();
      stopFlags?.();
    };
  }, []);
  return on;
}

/** What a year paid yearly saves against twelve months paid monthly, in whole units of `currency`. */
export function yearlySaving(plan: PaidPlan, currency: PlanCurrency): number {
  return Math.max(0, planPrice(plan, 'month', currency) * 12 - planPrice(plan, 'year', currency));
}
