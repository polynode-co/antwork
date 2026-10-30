import { PLANS } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import type { PaidPlan } from '@/lib/billing/entitlements';

export type Interval = 'month' | 'year';
export type CardPlan = 'free' | PaidPlan;

/**
 * The figures one card shows, read from `PLANS`:
 *   - `price`, per month: the monthly price, or the yearly one over twelve;
 *   - `yearTotal`, what a year costs;
 *   - with a discount (the founding offer, yearly only), `was` is the list
 *     monthly figure struck through and `firstYear` what the first year costs.
 * Strings in copy form (`usd`), without the dollar sign.
 */
export function planCardPrice(
  plan: CardPlan,
  interval: Interval,
  offerPercent: number | null
): { price: string; yearTotal: string; was: string | null; firstYear: string | null; saved: string | null } {
  if (plan === 'free') return { price: '0', yearTotal: '0', was: null, firstYear: null, saved: null };
  const figures = PLANS[plan];
  if (interval === 'month') {
    return { price: usd(figures.monthlyUsd), yearTotal: usd(figures.yearlyUsd), was: null, firstYear: null, saved: null };
  }
  const listMonthly = usd(figures.yearlyUsd / 12);
  if (offerPercent === null) {
    return { price: listMonthly, yearTotal: usd(figures.yearlyUsd), was: null, firstYear: null, saved: null };
  }
  const first = (figures.yearlyUsd * (100 - offerPercent)) / 100;
  // What the offer takes off the yearly price in that first year.
  return { price: usd(first / 12), yearTotal: usd(figures.yearlyUsd), was: listMonthly, firstYear: usd(first), saved: usd(figures.yearlyUsd - first) };
}
