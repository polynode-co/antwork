import { PLANS } from './entitlements';

/**
 * The Free/Pro numbers as copy placeholders, for every marketing surface that
 * quotes the plans: `{free}` accounts and `{posts}` posts a month on Free;
 * `${price}` a month or `${yearly}` a year for up to `{pro}` accounts on Pro;
 * `${extra}` a month (`${extraYearly}` a year) per account above that; a
 * `{trial}`-day trial.
 *
 * One object, so a page cannot fill `{free}` from one constant and `{price}`
 * from another. Pure and browser-safe, like `PLANS`.
 */
export const PLAN_COPY_VARS = {
  free: PLANS.free.accounts,
  posts: PLANS.free.postsPerMonth,
  pro: PLANS.pro.accounts,
  price: PLANS.pro.monthlyUsd,
  yearly: PLANS.pro.yearlyUsd,
  extra: PLANS.pro.extraAccountMonthlyUsd,
  extraYearly: PLANS.pro.extraAccountYearlyUsd,
  trial: PLANS.trialDays,
} as const;
