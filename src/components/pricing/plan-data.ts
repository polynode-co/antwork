/**
 * Per-account pricing: the first {FREE_ACCOUNT_ALLOWANCE} social accounts are free, every
 * account after that is ACCOUNT_PRICE_USD per month.
 *
 * The allowance itself lives in `@/lib/plan-limits` because the server enforces
 * it; this file only carries what marketing renders. Importing it there rather
 * than restating it is what stops the page advertising a number the product
 * does not honour.
 */
export const ACCOUNT_PRICE_USD = 5;

/**
 * Retained for the grandfathered Free/Pro subscribers only. Nothing in the
 * marketing site renders these any more — a new visitor cannot buy Pro, and
 * showing a $19 tier beside a $5-per-account calculator invites "which one am I
 * getting?".
 *
 * Kept because `getPlanFromPriceId` and the billing UI still resolve these plan
 * names for existing subscriptions.
 */
export const LEGACY_PLANS = {
  free: { id: 'free' as const, name: 'Free', monthlyPrice: 0, yearlyPrice: 0 },
  pro: { id: 'pro' as const, name: 'Pro', monthlyPrice: 19, yearlyPrice: 182 },
} as const;
