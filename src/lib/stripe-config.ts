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
 * Critical webhook events that should return HTTP 500 on processing failure
 * so Stripe retries them (up to 3 days with exponential backoff).
 * Non-critical events continue to return 200 on failure.
 */
export const CRITICAL_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
  // A partner's earning comes back off the ledger on these (#3401); lost, the
  // partner is paid for a payment that was refunded. A refund also issues its
  // TicketBAI corrective invoice (billing/invoicing).
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
] as const;
