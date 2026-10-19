/**
 * Per-account pricing: the first {FREE_ACCOUNT_ALLOWANCE} social accounts are free, every
 * account after that is ACCOUNT_PRICE_USD per month.
 *
 * Since pricing v2 this is what existing `usage` users are billed, and only the
 * in-app surfaces that run their per-account checkout render it (the picker,
 * the billing bar, the sidebar allowance, the paywall). Marketing quotes the
 * Free/Pro plans from `PLANS` (`@/lib/billing/entitlements`) instead.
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
