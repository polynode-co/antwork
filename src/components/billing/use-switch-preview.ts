'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { PaidPlan } from '@/lib/billing/entitlements';

export type SwitchPreview =
  | { state: 'idle' | 'loading' | 'failed' }
  | { state: 'ready'; amountDue: number; currency: string; startsAt: string | null };

/**
 * What switching a live plan would charge today, from Stripe's proration
 * preview (`/api/billing/pro/preview`), or, for a downgrade, the day it takes
 * over (`startsAt`). Asked only while `enabled`, so a
 * closed confirm step costs nothing.
 */
export function useSwitchPreview(
  enabled: boolean,
  plan: PaidPlan,
  interval: 'month' | 'year'
): SwitchPreview {
  const { user } = useAuth();
  const [preview, setPreview] = useState<SwitchPreview>({ state: 'idle' });

  useEffect(() => {
    if (!enabled || !user) return;
    let cancelled = false;
    setPreview({ state: 'loading' });
    (async () => {
      try {
        const response = await fetch('/api/billing/pro/preview', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${await user.getIdToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ plan, interval }),
        });
        if (!response.ok) throw await apiResponseError(response, 'Could not preview the switch');
        const body = (await response.json()) as { amountDue: number; currency: string; startsAt: string | null };
        if (!cancelled) setPreview({ state: 'ready', ...body });
      } catch (error) {
        // The confirm step falls back to saying "the prorated difference".
        reportClientFailure(error, 'billing.switch_preview');
        if (!cancelled) setPreview({ state: 'failed' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, user, plan, interval]);

  return preview;
}

/** `1234, 'usd'` → `$12.34`. */
export function formatMinor(amount: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).format(
    Math.abs(amount) / 100
  );
}
