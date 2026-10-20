import { PLANS } from './entitlements';

/**
 * The plan numbers as copy placeholders, for every marketing surface that
 * quotes the plans:
 *   - Free: `{free}` accounts and `{posts}` posts a month;
 *   - Builder: `{builder}` accounts for `${builderPrice}` a month, or
 *     `${builderYearly}` a year (`${builderYearlyMonthly}` a month);
 *   - Business: `{business}` accounts for `${businessPrice}` a month, or
 *     `${businessYearly}` a year (`${businessYearlyMonthly}` a month), and
 *     `${extra}` a month (`${extraYearly}` a year) per account above that;
 *   - a `{trial}`-day trial of Builder.
 *
 * One object, so a page cannot fill `{free}` from one constant and a price
 * from another. Pure and browser-safe, like `PLANS`.
 */
export const PLAN_COPY_VARS = {
  free: PLANS.free.accounts,
  posts: PLANS.free.postsPerMonth,
  builder: PLANS.builder.accounts,
  builderPrice: PLANS.builder.monthlyUsd,
  builderYearly: PLANS.builder.yearlyUsd,
  builderYearlyMonthly: PLANS.builder.yearlyUsd / 12,
  business: PLANS.business.accounts,
  businessPrice: PLANS.business.monthlyUsd,
  businessYearly: PLANS.business.yearlyUsd,
  businessYearlyMonthly: PLANS.business.yearlyUsd / 12,
  extra: PLANS.business.extraAccountMonthlyUsd,
  extraYearly: PLANS.business.extraAccountYearlyUsd,
  trial: PLANS.trialDays,
} as const;
