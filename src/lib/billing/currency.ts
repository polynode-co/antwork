import { PLANS, type ExtraAccountPlan, type PaidPlan } from './entitlements';
import type { XCreditKind } from './x-credits-rules';
import devPlansPriceIds from '../../../config/stripe/plans-price-ids.dev.json';
import prdPlansPriceIds from '../../../config/stripe/plans-price-ids.prd.json';

/**
 * The currencies the plans are priced in (#3411): USD, and EUR so a euro
 * payment settles into the EUR account without Stripe's conversion fee.
 *
 * Every paid price carries both: USD is the price's default currency, EUR a
 * `currency_options` entry (the infrastructure repo),
 * with the figures in `plans.json` (`monthlyEur`, `yearlyEur`, …). Stripe
 * Checkout picks the currency from where the buyer is: EUR in the countries
 * below, the price's USD elsewhere (Adaptive Pricing still shows other local
 * currencies, converted from USD). A subscription keeps its currency for life,
 * so a plan change bills in the one it started in.
 *
 * Pure and browser-safe, like `PLANS`.
 */
export type PlanCurrency = 'usd' | 'eur';

export const PLAN_CURRENCIES: readonly PlanCurrency[] = ['usd', 'eur'];

export function isPlanCurrency(value: unknown): value is PlanCurrency {
  return value === 'usd' || value === 'eur';
}

/** A Stripe currency (lowercase, any) as a plan currency, or `null` for one the plans are not priced in. */
export function planCurrencyOf(value: unknown): PlanCurrency | null {
  const code = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isPlanCurrency(code) ? code : null;
}

/**
 * Where the euro is the currency, so Stripe Checkout presents a EUR price:
 * the euro area (Bulgaria since 2026-01-01) and the countries that use the euro
 * without being in it. Anywhere else sees USD on our pages.
 */
export const EUR_COUNTRIES: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT',
  'LU', 'MT', 'NL', 'PT', 'SK', 'SI', 'ES',
  // Using the euro outside the euro area.
  'AD', 'MC', 'SM', 'VA', 'ME', 'XK',
]);

/**
 * Whether this environment's Stripe prices carry EUR. Terraform writes
 * `currencies` into `config/stripe/plans-price-ids.<env>.json` once the EUR
 * `currency_options` exist; until then Checkout can only charge USD, so no page
 * may show EUR. Read per call (not at load) so a test can swap the file.
 */
export function isEurOffered(): boolean {
  const ids = (process.env.NEXT_PUBLIC_ENV === 'prd' ? prdPlansPriceIds : devPlansPriceIds) as { currencies?: unknown };
  return Array.isArray(ids.currencies) && ids.currencies.includes('eur');
}

/**
 * The currency the pages show a visitor from `country` (a two-letter code),
 * the one Checkout will charge: EUR in the euro countries once the prices
 * carry it (`isEurOffered`), USD otherwise.
 */
export function currencyForCountry(country: string | null | undefined): PlanCurrency {
  const code = country?.trim().toUpperCase();
  return code && EUR_COUNTRIES.has(code) && isEurOffered() ? 'eur' : 'usd';
}

/**
 * The currency to show someone: their subscription's when they have one (it
 * never changes), else where they are.
 */
export function displayCurrency(input: { subscriptionCurrency?: unknown; country?: string | null }): PlanCurrency {
  return planCurrencyOf(input.subscriptionCurrency) ?? currencyForCountry(input.country);
}

type Interval = 'month' | 'year';

/** A plan's list price in whole units of `currency`, from `plans.json`. */
export function planPrice(plan: PaidPlan, interval: Interval, currency: PlanCurrency): number {
  const p = PLANS[plan];
  if (currency === 'eur') return interval === 'year' ? p.yearlyEur : p.monthlyEur;
  return interval === 'year' ? p.yearlyUsd : p.monthlyUsd;
}

/** One extra account's list price in whole units of `currency` (Agency, the plan that bills extras). */
export function extraAccountPrice(plan: ExtraAccountPlan, interval: Interval, currency: PlanCurrency): number {
  const p = PLANS[plan];
  if (currency === 'eur') return interval === 'year' ? p.extraAccountYearlyEur : p.extraAccountMonthlyEur;
  return interval === 'year' ? p.extraAccountYearlyUsd : p.extraAccountMonthlyUsd;
}

/** An X credit pack's price in `currency`, from `plans.json` (`xCredits.<kind>.usd` / `.eur`). */
export function xCreditPackPrice(kind: XCreditKind, currency: PlanCurrency): number {
  return PLANS.xCredits[kind][currency];
}

/**
 * A copy amount (`usd()`'s string, `19` or `7.50`) with the currency's sign,
 * for every price the pages print: `$19` / `€19` in English, `19 $` / `19 €`
 * in Spanish, the way every es message writes a price (#3263).
 */
export function money(amount: string, locale: string, currency: PlanCurrency = 'usd'): string {
  const sign = currency === 'eur' ? '€' : '$';
  return locale === 'es' ? `${amount.replace('.', ',')} ${sign}` : `${sign}${amount}`;
}

/**
 * `amountMinor` of `from` in minor units of `to`, at the plans' own list
 * parity (Pro's monthly price in each), for a credit that must land in another
 * currency than the payment that earned it (a referral credit on a customer
 * billed in the other one). No exchange rate: our prices are the rate.
 */
export function convertAtListParity(amountMinor: number, from: PlanCurrency, to: PlanCurrency): number {
  if (from === to) return amountMinor;
  return Math.floor((amountMinor * planPrice('builder', 'month', to)) / planPrice('builder', 'month', from));
}
