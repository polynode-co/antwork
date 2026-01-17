/**
 * Stripe Configuration Constants
 * 
 * Centralized configuration for Stripe-related settings including
 * trial periods, retry logic, and other magic numbers.
 */

/**
 * Trial period configuration
 */
export const TRIAL_PERIOD_DAYS = parseInt(process.env.TRIAL_PERIOD_DAYS || '7', 10);

/**
 * Webhook timeout configuration
 */
export const WEBHOOK_CONFIG = {
  TIMEOUT_MS: 25000, // 25 seconds (Stripe expects response within 30 seconds)
} as const;

/**
 * Subscription limit configuration
 */
export const SUBSCRIPTION_LIMITS = {
  MAX_SUBSCRIPTIONS_PER_CUSTOMER: 100, // Max subscriptions to check per customer
} as const;

/**
 * Proration behavior configuration
 */
export const PRORATION_BEHAVIOR = {
  DEFAULT: 'always_invoice' as const,
  // Other options: 'create_prorations', 'none'
} as const;
