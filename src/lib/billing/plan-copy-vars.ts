import { PLANS } from './entitlements';

/**
 * A dollar amount as copy shows it: whole dollars bare (`15`), anything else
 * with cents (`2.50`), never `2.5`. Every plan price is whole dollars today
 * (`pricing-limits.test.ts`); this keeps a future one from printing badly. A
 * string, so ICU copy prints it as is rather than localising it.
 */
export function usd(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

/**
 * The plan numbers as copy placeholders, for every marketing surface that
 * quotes the plans:
 *   - Free: `{free}` accounts and `{posts}` posts a month;
 *   - Pro: `{builder}` accounts for `${builderPrice}` a month, or
 *     `${builderYearly}` a year (`${builderYearlyMonthly}` a month);
 *   - Business: `{business}` accounts for `${businessPrice}` a month, or
 *     `${businessYearly}` a year (`${businessYearlyMonthly}` a month), and
 *     `${extra}` a month (`${extraYearly}` a year) per account above that;
 *   - yearly is `{yearlySave}`% off; a `{trial}`-day trial of Pro.
 *
 * One object, so a page cannot fill `{free}` from one constant and a price
 * from another. Pure and browser-safe, like `PLANS`.
 */
export const PLAN_COPY_VARS = {
  free: PLANS.free.accounts,
  posts: PLANS.free.postsPerMonth,
  builder: PLANS.builder.accounts,
  builderPrice: usd(PLANS.builder.monthlyUsd),
  builderYearly: usd(PLANS.builder.yearlyUsd),
  builderYearlyMonthly: usd(PLANS.builder.yearlyUsd / 12),
  business: PLANS.business.accounts,
  businessPrice: usd(PLANS.business.monthlyUsd),
  businessYearly: usd(PLANS.business.yearlyUsd),
  businessYearlyMonthly: usd(PLANS.business.yearlyUsd / 12),
  extra: usd(PLANS.business.extraAccountMonthlyUsd),
  extraYearly: usd(PLANS.business.extraAccountYearlyUsd),
  yearlySave: PLANS.yearlyDiscountPercent,
  trial: PLANS.trialDays,
} as const;
