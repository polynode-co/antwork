import { PLANS, type PaidPlan } from './entitlements';
import { extraAccountPrice, money, planPrice, type PlanCurrency } from './currency';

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
 * A `usd()` amount with its sign: `$19` / `€19` in English, `19 $` / `19 €` in
 * Spanish (`currency.ts`).
 */
export { money };

/**
 * The plan numbers as copy placeholders, for every marketing surface that
 * quotes the plans:
 *   - Free: `{free}` accounts and `{posts}` posts a month;
 *   - Pro: `{builder}` accounts for `${builderPrice}` a month, or
 *     `${builderYearly}` a year (`${builderYearlyMonthly}` a month);
 *   - Business: `{business}` accounts for `${businessPrice}` a month, or
 *     `${businessYearly}` a year (`${businessYearlyMonthly}` a month), and
 *     no extra accounts: above that the next plan is Scale;
 *   - Scale: `{scale}` accounts for `${scalePrice}` a month, or
 *     `${scaleYearly}` a year (`${scaleYearlyMonthly}` a month), and no extra
 *     accounts either: above that the next plan is Agency;
 *   - Agency: `{agency}` accounts for `${agencyPrice}` a month, or
 *     `${agencyYearly}` a year (`${agencyYearlyMonthly}` a month), and
 *     `${agencyExtra}` a month (`${agencyExtraYearly}` a year) per account
 *     above that;
 *   - yearly is `{yearlySave}`% off; a `{trial}`-day trial of Pro;
 *   - media storage, in GB, across all the owner's workspaces: `{freeStorage}`,
 *     `{builderStorage}`, `{businessStorage}`, `{scaleStorage}`, `{agencyStorage}`.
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
  scale: PLANS.scale.accounts,
  scalePrice: usd(PLANS.scale.monthlyUsd),
  scaleYearly: usd(PLANS.scale.yearlyUsd),
  scaleYearlyMonthly: usd(PLANS.scale.yearlyUsd / 12),
  agency: PLANS.agency.accounts,
  agencyPrice: usd(PLANS.agency.monthlyUsd),
  agencyYearly: usd(PLANS.agency.yearlyUsd),
  agencyYearlyMonthly: usd(PLANS.agency.yearlyUsd / 12),
  agencyExtra: usd(PLANS.agency.extraAccountMonthlyUsd),
  agencyExtraYearly: usd(PLANS.agency.extraAccountYearlyUsd),
  yearlySave: PLANS.yearlyDiscountPercent,
  trial: PLANS.trialDays,
  freeStorage: PLANS.free.mediaStorageGb,
  builderStorage: PLANS.builder.mediaStorageGb,
  businessStorage: PLANS.business.mediaStorageGb,
  scaleStorage: PLANS.scale.mediaStorageGb,
  agencyStorage: PLANS.agency.mediaStorageGb,
} as const;

/**
 * `PLAN_COPY_VARS` with every price as money in `currency`, sign included
 * (`$19`, `€19`, `19 €`), for the messages that print the price with the sign
 * the reader is charged in (#3411): the `/pricing` FAQ and the upgrade
 * reasons. Those messages write `{builderPrice}`, never `${builderPrice}`.
 */
export function planMoneyVars(currency: PlanCurrency, locale: string) {
  const m = (amount: number) => money(usd(amount), locale, currency);
  const price = (plan: PaidPlan, interval: 'month' | 'year') => planPrice(plan, interval, currency);
  return {
    ...PLAN_COPY_VARS,
    freePrice: m(0),
    builderPrice: m(price('builder', 'month')),
    builderYearly: m(price('builder', 'year')),
    builderYearlyMonthly: m(price('builder', 'year') / 12),
    businessPrice: m(price('business', 'month')),
    businessYearly: m(price('business', 'year')),
    businessYearlyMonthly: m(price('business', 'year') / 12),
    scalePrice: m(price('scale', 'month')),
    scaleYearly: m(price('scale', 'year')),
    scaleYearlyMonthly: m(price('scale', 'year') / 12),
    agencyPrice: m(price('agency', 'month')),
    agencyYearly: m(price('agency', 'year')),
    agencyYearlyMonthly: m(price('agency', 'year') / 12),
    agencyExtra: m(extraAccountPrice('agency', 'month', currency)),
    agencyExtraYearly: m(extraAccountPrice('agency', 'year', currency)),
  };
}
