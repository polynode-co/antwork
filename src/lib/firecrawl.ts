/**
 * Firecrawl client singleton
 * Provides a shared Firecrawl instance across the application
 */

import Firecrawl from '@mendable/firecrawl-js';

// Lazy-initialize Firecrawl client to avoid build-time errors
let firecrawlInstance: Firecrawl | null = null;

/**
 * Get or create the Firecrawl client instance
 * @throws {Error} If FIRECRAWL_API_KEY environment variable is not set
 */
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



