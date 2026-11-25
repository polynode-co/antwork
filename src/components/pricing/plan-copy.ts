import { useLocale, useTranslations } from 'next-intl';
import { PLAN_COPY_VARS, money } from '@/lib/billing/plan-copy-vars';
import { PLANS } from '@/lib/billing/entitlements';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useDisplayCurrency } from './use-display-currency';
import type { CardPlan, Interval } from './plan-prices';

export const CARD_PLANS: readonly CardPlan[] = ['free', 'builder', 'business', 'scale', 'agency'];

/** The `/pricing` "For your brand" group: every plan but Agency, which has a block of its own. */
/** "01"…"05": a plan's place on the ladder, shown as a small mono index. */
export const planIndex = (plan: CardPlan): string => String(CARD_PLANS.indexOf(plan) + 1).padStart(2, '0');

export const BRAND_PLANS: readonly CardPlan[] = CARD_PLANS.filter((plan) => plan !== 'agency');

/** A plan's checklist lines, as message keys under `plans.<plan>.features`. */
function featureKeys(plan: CardPlan, freePaused: boolean): string[] {
  switch (plan) {
    case 'free':
      return ['accounts', 'posts', 'ai', 'workspaces', freePaused ? 'paused' : 'caps'];
    case 'builder':
      return ['accounts', 'posts', 'analytics', 'caps', 'workspaces', 'teammates'];
    case 'business':
    case 'scale':
      // Extra-account prices live in the compare table, not on the cards.
      return ['accounts', 'posts', 'analytics', 'caps', 'workspaces'];
    case 'agency':
      return ['accounts', 'approvals', 'clientLinks', 'reports', 'allClients'];
  }
}

/**
 * The card copy, shared by `/pricing`, the landing and `/billing`. Every
 * number is a placeholder filled from `PLAN_COPY_VARS` (`PLANS`), so the cards
 * cannot quote a figure nobody is charged (`pricing-limits.test.ts`).
 */
export function usePlanCopy() {
  const t = useTranslations('aiNative.pricingPage.plans');
  const locale = useLocale();
  const { subscription } = useSubscriptionContext();
  // The reader's subscription currency once they pay, else where they are (#3411).
  const currency = useDisplayCurrency(subscription?.plans?.currency ?? null);
  const vars = { ...PLAN_COPY_VARS, workspaces: PLANS.free.workspaces };
  /**
   * A plan's checklist. `accounts: false` drops the accounts line, for the
   * `/pricing` cards that show the count as a large number above the list.
   */
  const features = (
    plan: CardPlan,
    _interval: Interval,
    opts: { freePaused?: boolean; accounts?: boolean } = {}
  ): string[] =>
    featureKeys(plan, opts.freePaused ?? false)
      .filter((key) => opts.accounts !== false || key !== 'accounts')
      .map((key) => t(`${plan}.features.${key}`, vars));
  return {
    t,
    locale,
    currency,
    /** A copy amount (`usd()`'s string) with the reader's currency sign. */
    money: (amount: string) => money(amount, locale, currency),
    vars,
    name: (plan: CardPlan) => t(`${plan}.name`),
    tagline: (plan: CardPlan) => t(`${plan}.tagline`),
    features,
  };
}
