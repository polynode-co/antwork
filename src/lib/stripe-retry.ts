/**
 * Stripe API Retry Logic
 * 
 * Handles retries for Stripe API calls with exponential backoff,
 * specifically handling rate limits (HTTP 429) and transient errors.
 */

import Stripe from 'stripe';

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  retryableStatusCodes?: number[];
}

const DEFAULT_RETRY_OPTIONS: Required<RetryOptions> = {
  maxRetries: 3,
  baseDelayMs: 1000, // 1 second
  maxDelayMs: 10000, // 10 seconds
  retryableStatusCodes: [429, 500, 502, 503, 504], // Rate limit and server errors
};

/**
 * Check if an error is retryable
 */
function isRetryableError(error: unknown): boolean {
  if (error instanceof Stripe.errors.StripeError) {
    // Retry on rate limit errors
    if (error.type === 'StripeRateLimitError') {
      return true;
    }
    
    // Retry on API connection errors
    if (error.type === 'StripeConnectionError') {
      return true;
    }
    
    // Retry on API errors with retryable status codes
    if (error.type === 'StripeAPIError') {
      const statusCode = (error as Stripe.errors.StripeAPIError).statusCode;
      if (statusCode === undefined) {
        return false;
      }
      return DEFAULT_RETRY_OPTIONS.retryableStatusCodes.includes(statusCode);
    }
  }
  
  // Retry on network errors
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('network') || 
           message.includes('timeout') || 
           message.includes('econnreset') ||
           message.includes('enotfound');
  }
  
  return false;
}

/**
 * Calculate delay for exponential backoff with jitter
 */
function calculateDelay(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  // Exponential backoff: baseDelay * 2^attempt
  const exponentialDelay = baseDelayMs * Math.pow(2, attempt);
  
  // Add jitter (random 0-25% of delay) to prevent thundering herd
  const jitter = Math.random() * exponentialDelay * 0.25;
  
  // Cap at max delay
  return Math.min(exponentialDelay + jitter, maxDelayMs);
}

/**
 * Retry a Stripe API call with exponential backoff
 * 
 * @param fn - Function that returns a Promise (the Stripe API call)
 * @param options - Retry configuration options
 * @returns Result of the API call
 * @throws Last error if all retries are exhausted
 */
export async function retryStripeCall<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const config = { ...DEFAULT_RETRY_OPTIONS, ...options };
  let lastError: unknown;
  
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      // error-reporting: log-only — on the branch that does NOT rethrow. Same
      // shape as `token-refresh-service`: retryable errors loop, the last
      // attempt breaks out to the throw below the loop.
      lastError = error;
      
      // Don't retry if error is not retryable
      if (!isRetryableError(error)) {
        throw error;
      }
      
      // Don't retry on last attempt
      if (attempt >= config.maxRetries) {
        break;
      }
      
      // Calculate delay with exponential backoff
      const delay = calculateDelay(attempt, config.baseDelayMs, config.maxDelayMs);
      
      // Extract retry-after header if available (for rate limits)
      let retryAfter: number | undefined;
      if (error instanceof Stripe.errors.StripeRateLimitError) {
        const rateLimitError = error as Stripe.errors.StripeRateLimitError & {
          headers?: Record<string, string | string[] | undefined>;
        };
        const headers = rateLimitError.headers;
        if (headers && headers['retry-after']) {
          const retryAfterValue = Array.isArray(headers['retry-after']) 
            ? headers['retry-after'][0] 
            : headers['retry-after'];
          if (retryAfterValue) {
            retryAfter = parseInt(retryAfterValue, 10) * 1000; // Convert to milliseconds
          }
        }
      }
      
      // Use retry-after if available, otherwise use calculated delay
      const actualDelay = retryAfter ? Math.min(retryAfter, config.maxDelayMs) : delay;
      
      console.warn(
        `Stripe API call failed (attempt ${attempt + 1}/${config.maxRetries + 1}), retrying in ${actualDelay}ms...`,
        error instanceof Error ? error.message : String(error)
      );
      
      await new Promise(resolve => setTimeout(resolve, actualDelay));
    }
  }
  
  // All retries exhausted
  throw lastError;
}
