/**
 * Shared utilities for brand extraction endpoints
 */

import Firecrawl from '@mendable/firecrawl-js';

// Lazy-initialize Firecrawl client to avoid build-time errors
let firecrawlInstance: Firecrawl | null = null;

export function getFirecrawl(): Firecrawl {
  if (!firecrawlInstance) {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    if (!apiKey) {
      throw new Error('FIRECRAWL_API_KEY environment variable is not set');
    }
    firecrawlInstance = new Firecrawl({ apiKey });
  }
  return firecrawlInstance;
}

// Request deduplication map to prevent multiple simultaneous requests for the same URL + type
const pendingExtractions = new Map<string, Promise<unknown>>();

/**
 * Get or create an extraction request (deduplication)
 * @param url - The URL to extract from
 * @param extractFn - The extraction function to run
 * @param extractionType - Optional type identifier (e.g., 'branding', 'brand-data', 'target-audience')
 */
export async function getOrCreateExtraction<T>(
  url: string,
  extractFn: () => Promise<T>,
  extractionType?: string
): Promise<T> {
  const normalizedUrl = normalizeUrl(url);
  
  // Create a unique key that includes both URL and extraction type
  const cacheKey = extractionType ? `${normalizedUrl}::${extractionType}` : normalizedUrl;
  
  // Check if there's already a pending extraction for this URL + type
  const existingRequest = pendingExtractions.get(cacheKey);
  if (existingRequest) {
    console.log('[Brand Extraction] Reusing existing extraction request for:', cacheKey);
    return existingRequest as Promise<T>;
  }
  
  // Create new extraction request
  console.log('[Brand Extraction] Creating new extraction request for:', cacheKey);
  const extractionPromise = extractFn()
    .finally(() => {
      // Clean up after completion or error
      pendingExtractions.delete(cacheKey);
    });
  
  pendingExtractions.set(cacheKey, extractionPromise);
  return extractionPromise;
}

/**
 * Create a timeout promise that rejects after specified milliseconds
 */
export function createTimeoutPromise(ms: number, operation: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error(`${operation} timed out after ${ms}ms`));
    }, ms);
  });
}

/**
 * Wrap a promise with a timeout
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  operation: string
): Promise<T> {
  return Promise.race([
    promise,
    createTimeoutPromise(timeoutMs, operation),
  ]);
}

/**
 * Retry a function with exponential backoff
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries?: number;
    initialDelay?: number;
    maxDelay?: number;
    backoffMultiplier?: number;
    operation: string;
  }
): Promise<T> {
  const {
    maxRetries = 2, // Reduced from 3 to 2 for faster failure detection
    initialDelay = 1000, // Reduced from 2000ms to 1000ms
    maxDelay = 3000, // Reduced from 10000ms to 3000ms for faster retries
    backoffMultiplier = 2,
    operation,
  } = options;

  let lastError: Error | null = null;
  let delay = initialDelay;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`[Brand Extraction] ${operation} - Attempt ${attempt}/${maxRetries}`);
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      
      // Don't retry on certain errors (including insufficient credits)
      if (
        isInsufficientCreditsError(error) ||
        lastError.message.includes('404') ||
        lastError.message.includes('401') ||
        lastError.message.includes('403') ||
        lastError.message.includes('Invalid URL') ||
        lastError.message.includes('FIRECRAWL_API_KEY')
      ) {
        console.error(`[Brand Extraction] ${operation} - Non-retryable error:`, lastError.message);
        throw lastError;
      }

      if (attempt < maxRetries) {
        console.warn(
          `[Brand Extraction] ${operation} - Attempt ${attempt} failed: ${lastError.message}. Retrying in ${delay}ms...`
        );
        await new Promise(resolve => setTimeout(resolve, delay));
        delay = Math.min(delay * backoffMultiplier, maxDelay);
      } else {
        console.error(`[Brand Extraction] ${operation} - All ${maxRetries} attempts failed`);
      }
    }
  }

  throw lastError || new Error(`${operation} failed after ${maxRetries} attempts`);
}

/**
 * Normalize website URL to ensure it has protocol
 */
export function normalizeUrl(url: string): string {
  if (!url) return '';
  
  // If already has protocol, return as is
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  
  // Add https:// if missing
  return `https://${url}`;
}

/**
 * Extract domain from URL
 */
export function extractDomain(url: string): string | null {
  try {
    const urlObj = new URL(normalizeUrl(url));
    return urlObj.hostname.replace(/^www\./, ''); // Remove www. prefix
  } catch {
    return null;
  }
}

/**
 * Validate URL accessibility before scraping
 * Note: This is a lightweight check. Many false negatives are expected due to bot protection.
 */
export async function validateUrl(url: string): Promise<boolean> {
  try {
    const normalizedUrl = normalizeUrl(url);
    console.log('[Brand Extraction] Validating URL accessibility:', normalizedUrl);
    
    const response = await withTimeout(
      fetch(normalizedUrl, {
        method: 'HEAD',
        redirect: 'follow',
      }),
      10000, // 10 second timeout for validation
      'URL validation'
    );
    
    // Allow many status codes that indicate the site exists but may have restrictions
    const isValid = 
      response.ok || // 200-299
      (response.status >= 300 && response.status < 400) || // Redirects
      response.status === 403 || // Forbidden (Firecrawl can often bypass)
      response.status === 405 || // Method Not Allowed
      response.status === 429; // Rate Limited (temporary)
    
    const statusMessage = isValid ? '✓ Accessible' : '✗ Inaccessible';
    console.log(`[Brand Extraction] URL validation: ${statusMessage} (Status: ${response.status})`);
    
    return isValid;
  } catch (error) {
    console.warn('[Brand Extraction] URL validation failed:', error);
    // Return true to allow attempt even if validation fails (DNS errors, timeouts, etc.)
    // Firecrawl may still be able to access the site
    return true;
  }
}

/**
 * Check if an error is a Firecrawl insufficient credits error (402)
 */
export function isInsufficientCreditsError(error: unknown): boolean {
  if (error && typeof error === 'object') {
    // Check for Firecrawl SDK error structure
    const err = error as Record<string, unknown>;
    
    // Check status code
    if (err.status === 402 || err.statusCode === 402) {
      return true;
    }
    
    // Check error message
    const errorMessage = String(err.message || err.error || '').toLowerCase();
    if (
      errorMessage.includes('insufficient credits') ||
      errorMessage.includes('402') ||
      (errorMessage.includes('credits') && errorMessage.includes('upgrade'))
    ) {
      return true;
    }
    
    // Check details object
    if (err.details && typeof err.details === 'object') {
      const details = err.details as Record<string, unknown>;
      const detailsMessage = String(details.error || details.message || '').toLowerCase();
      if (
        detailsMessage.includes('insufficient credits') ||
        detailsMessage.includes('402') ||
        (detailsMessage.includes('credits') && detailsMessage.includes('upgrade'))
      ) {
        return true;
      }
    }
  }
  
  // Check Error instance
  if (error instanceof Error) {
    const errorMessage = error.message.toLowerCase();
    if (
      errorMessage.includes('insufficient credits') ||
      errorMessage.includes('402') ||
      (errorMessage.includes('credits') && errorMessage.includes('upgrade'))
    ) {
      return true;
    }
  }
  
  return false;
}

// Export error handling utilities
export function handleExtractionError(error: unknown) {
  // Check for insufficient credits first
  if (isInsufficientCreditsError(error)) {
    return {
      error: 'Brand extraction service credits have been exhausted.',
      details: [
        '• The Firecrawl service account needs additional credits',
        '• This is a temporary limitation that will be resolved by the service administrator'
      ],
      suggestion: 'Please contact support to restore brand extraction service, or try again later.',
      status: 402,
      isCreditsError: true
    };
  }
  
  if (error instanceof Error) {
    const errorMessage = error.message.toLowerCase();
    
    // Timeout errors
    if (errorMessage.includes('timeout') || errorMessage.includes('etimedout') || errorMessage.includes('timed out')) {
      return {
        error: 'The website took too long to respond. This could be due to:',
        details: [
          '• The website is slow or temporarily unavailable',
          '• The website has bot protection that blocks automated access',
          '• Network connectivity issues'
        ],
        suggestion: 'Please try again in a few moments or try a different website URL.',
        status: 408
      };
    }
    
    // Network/DNS errors
    if (errorMessage.includes('fetch failed') || errorMessage.includes('enotfound') || errorMessage.includes('econnrefused')) {
      return {
        error: 'Unable to connect to the website.',
        details: [
          '• The URL may be incorrect or the website may be down',
          '• The website may not be publicly accessible',
          '• There may be network connectivity issues'
        ],
        suggestion: 'Please verify the URL is correct and the website is accessible.',
        status: 400
      };
    }
    
    // SSL/TLS errors
    if (errorMessage.includes('certificate') || errorMessage.includes('ssl') || errorMessage.includes('tls')) {
      return {
        error: 'Security certificate error when accessing the website.',
        suggestion: 'The website may have an invalid or expired SSL certificate. Please contact the website administrator.',
        status: 502
      };
    }
    
    // Authentication/API key errors
    if (errorMessage.includes('api key') || errorMessage.includes('authentication') || errorMessage.includes('unauthorized')) {
      return {
        error: 'Brand extraction service configuration error.',
        suggestion: 'Please contact support for assistance.',
        status: 500
      };
    }
    
    // Rate limiting
    if (errorMessage.includes('rate limit') || errorMessage.includes('too many requests') || errorMessage.includes('429')) {
      return {
        error: 'Rate limit exceeded.',
        suggestion: 'Please wait a few minutes before trying again.',
        status: 429
      };
    }
    
    // 404/403 errors
    if (errorMessage.includes('404') || errorMessage.includes('not found')) {
      return {
        error: 'Website not found.',
        suggestion: 'Please check that the URL is correct and the website exists.',
        status: 404
      };
    }
    
    if (errorMessage.includes('403') || errorMessage.includes('forbidden')) {
      return {
        error: 'Access to the website is forbidden.',
        suggestion: 'The website may be blocking automated access. Please try a different website or contact support.',
        status: 403
      };
    }
  }

  // Generic error fallback
  return {
    error: 'Failed to extract brand information.',
    suggestion: 'An unexpected error occurred. Please try again later or contact support if the problem persists.',
    status: 500
  };
}



