import { usd } from '@/lib/billing/plan-copy-vars';
import { planPrice, type PlanCurrency } from '@/lib/billing/currency';
import type { PaidPlan } from '@/lib/billing/entitlements';

export type Interval = 'month' | 'year';
export type CardPlan = 'free' | PaidPlan;

/**
 * The figures one card shows, read from `PLANS` in `currency` (USD unless the
 * reader is charged in EUR, `useDisplayCurrency`):
 *   - `price`, per month: the monthly price, or the yearly one over twelve;
 *   - `yearTotal`, what a year costs;
 *   - with a discount (the founding offer, yearly only), `was` is the list
 *     monthly figure struck through and `firstYear` what the first year costs.
 * Strings in copy form (`usd`), without the sign: `money()` adds it.
 */
export function planCardPrice(
  plan: CardPlan,
  interval: Interval,
  offerPercent: number | null,
  currency: PlanCurrency = 'usd'
): { price: string; yearTotal: string; was: string | null; firstYear: string | null; saved: string | null } {
  if (plan === 'free') return { price: '0', yearTotal: '0', was: null, firstYear: null, saved: null };
  const monthly = planPrice(plan, 'month', currency);
  const yearly = planPrice(plan, 'year', currency);
  if (interval === 'month') {
    return { price: usd(monthly), yearTotal: usd(yearly), was: null, firstYear: null, saved: null };
  }
  const listMonthly = usd(yearly / 12);
  if (offerPercent === null) {
    return { price: listMonthly, yearTotal: usd(yearly), was: null, firstYear: null, saved: null };
  }
  const first = (yearly * (100 - offerPercent)) / 100;
  // What the offer takes off the yearly price in that first year.
  return { price: usd(first / 12), yearTotal: usd(yearly), was: listMonthly, firstYear: usd(first), saved: usd(yearly - first) };
}
