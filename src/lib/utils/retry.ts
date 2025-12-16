/**
 * Retry a function with exponential backoff
 * @param fn - Function to retry
 * @param options - Retry options
 * @returns Result of the function
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
    backoffMultiplier?: number;
    retryableErrors?: (error: unknown) => boolean;
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    initialDelayMs = 1000,
    maxDelayMs = 30000,
    backoffMultiplier = 2,
    retryableErrors = (error: unknown) => {
      // Default: retry on 429 (rate limit) and 500+ errors
      if (error instanceof Error) {
        // Vertex AI often returns 429 as "Resource exhausted" or similar in the message
        // The error object might differ depending on the library (GoogleAuthError vs plain Error)
        const message = error.message.toLowerCase();
        // Check for specific Vertex AI 429 patterns
        // Also check for 'quota exceeded'
        return (
          message.includes('429') ||
          message.includes('rate limit') ||
          message.includes('resource exhausted') ||
          message.includes('too many requests') ||
          message.includes('quota exceeded') ||
          // Retry on 5xx errors from Google/Vertex
          message.includes('500') ||
          message.includes('502') ||
          message.includes('503') ||
          message.includes('internal server error')
        );
      }
      return false;
    },
  } = options;

  let lastError: unknown;
  let delay = initialDelayMs;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      // Don't retry if it's the last attempt or error is not retryable
      if (attempt === maxRetries || !retryableErrors(error)) {
        throw error;
      }

      // Calculate delay with truncated exponential backoff + jitter
      // Google recommends truncated exponential backoff to avoid thundering herd
      const baseDelay = Math.min(delay, maxDelayMs);
      // Add jitter (random 0-25% of delay) to prevent synchronized retries
      const jitter = Math.floor(Math.random() * (baseDelay * 0.25));
      const currentDelay = baseDelay + jitter;
      
      console.log(
        `⚠️ Retry attempt ${attempt + 1}/${maxRetries} after ${currentDelay}ms delay (base: ${baseDelay}ms + jitter: ${jitter}ms)`,
        error instanceof Error ? error.message : String(error)
      );

      // Wait before retrying
      await new Promise((resolve) => setTimeout(resolve, currentDelay));

      // Increase delay for next retry (truncated exponential backoff)
      delay = Math.min(delay * backoffMultiplier, maxDelayMs);
    }
  }

  throw lastError;
}

/**
 * Delay execution by a random amount to avoid thundering herd
 * @param minMs - Minimum delay in milliseconds
 * @param maxMs - Maximum delay in milliseconds
 */
export function randomDelay(minMs: number = 100, maxMs: number = 1000): Promise<void> {
  const delay = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, delay));
}




































