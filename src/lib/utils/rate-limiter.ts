/**
 * Application-level rate limiter for Vertex AI API calls
 * Implements a token bucket algorithm to prevent 429 errors
 * 
 * According to Google's documentation:
 * - Use global endpoint when possible (us-central1)
 * - Implement truncated exponential backoff
 * - Smooth traffic and reduce large spikes
 */

interface RateLimiterOptions {
  maxConcurrent: number; // Maximum concurrent requests
  minDelayMs: number; // Minimum delay between requests
}

class RateLimiter {
  private queue: Array<() => void> = [];
  private running = 0;
  private lastRequestTime = 0;
  private readonly maxConcurrent: number;
  private readonly minDelayMs: number;

  constructor(options: RateLimiterOptions) {
    this.maxConcurrent = options.maxConcurrent;
    this.minDelayMs = options.minDelayMs;
  }

  async acquire(): Promise<void> {
    return new Promise((resolve) => {
      this.queue.push(resolve);
      this.processQueue();
    });
  }

  release(): void {
    this.running--;
    this.processQueue();
  }

  private async processQueue(): Promise<void> {
    if (this.running >= this.maxConcurrent || this.queue.length === 0) {
      return;
    }

    // Enforce minimum delay between requests
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    if (timeSinceLastRequest < this.minDelayMs) {
      const delay = this.minDelayMs - timeSinceLastRequest;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    const next = this.queue.shift();
    if (next) {
      this.running++;
      this.lastRequestTime = Date.now();
      next();
    }
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

// Global rate limiters for different API types
// Tuned based on Google Vertex AI recommended limits (supports 10+ concurrent)
// Reference: https://cloud.google.com/vertex-ai/docs/quotas
export const imageGenerationLimiter = new RateLimiter({
  maxConcurrent: 3, // 3 concurrent image generations
  minDelayMs: 500, // 500ms between image requests
});

export const textGenerationLimiter = new RateLimiter({
  maxConcurrent: 8, // 8 concurrent text generations (Vertex AI handles this well)
  minDelayMs: 100, // 100ms between text requests
});








