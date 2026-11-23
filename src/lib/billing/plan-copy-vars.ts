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
 * A `usd()` amount with its sign, for prices code prints outside the messages:
 * `$19` and `$7.50` in English, `19 $` and `7,50 $` in Spanish, the way every
 * es message writes `{price} $` (#3263).
 */
export function money(amount: string, locale: string): string {
  return locale === 'es' ? `${amount.replace('.', ',')} $` : `$${amount}`;
}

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
