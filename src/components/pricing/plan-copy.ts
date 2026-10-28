import { useTranslations } from 'next-intl';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { PLANS } from '@/lib/billing/entitlements';
import type { CardPlan, Interval } from './plan-prices';

export const CARD_PLANS: readonly CardPlan[] = ['free', 'builder', 'business', 'scale', 'agency'];

/**
 * The card copy, shared by `/pricing`, the landing and `/billing`. Every
 * number is a placeholder filled from `PLAN_COPY_VARS` (`PLANS`), so the cards
 * cannot quote a figure nobody is charged (`pricing-limits.test.ts`).
 */
export function usePlanCopy() {
  const t = useTranslations('aiNative.pricingPage.plans');
  const vars = { ...PLAN_COPY_VARS, workspaces: PLANS.free.workspaces };
  const features = (plan: CardPlan, interval: Interval, opts: { freePaused?: boolean } = {}): string[] => {
    const f = (key: string) => t(`${plan}.features.${key}`, vars);
    switch (plan) {
      case 'free':
        return ['accounts', 'posts', 'ai', 'workspaces', opts.freePaused ? 'paused' : 'caps'].map(f);
      case 'builder':
        return ['accounts', 'posts', 'analytics', 'caps', 'workspaces', 'teammates'].map(f);
      case 'business':
      case 'scale':
        // Extra-account prices live in the compare table, not on the cards.
        return ['accounts', 'posts', 'analytics', 'caps', 'workspaces'].map(f);
      case 'agency':
        return ['accounts', 'approvals', 'clientLinks', 'reports', 'allClients'].map(f);
    }
  };
  return {
    t,
    vars,
    name: (plan: CardPlan) => t(`${plan}.name`),
    tagline: (plan: CardPlan) => t(`${plan}.tagline`),
    features,
  };
}
