/**
 * AI Credits Configuration
 * 
 * This file contains the configuration for AI credit calculation and tracking.
 * Credits are based on actual token usage from the Gemini API.
 */

/**
 * Number of tokens that equal 1 AI credit
 * Based on average post generation: ~2000 tokens (1500 input + 500 output)
 * 
 * Adjust this value to change the credit-to-token conversion rate
 */
export const TOKENS_PER_CREDIT = 2000;

/**
 * Calculate AI credits from token usage
 * @param promptTokens - Number of input/prompt tokens used
 * @param outputTokens - Number of output/completion tokens generated
 * @returns Number of credits used (always at least 1, rounded up)
 */
export function calculateCreditsFromTokens(
  promptTokens: number,
  outputTokens: number
): number {
  const totalTokens = promptTokens + outputTokens;
  return Math.max(1, Math.ceil(totalTokens / TOKENS_PER_CREDIT));
}

/**
 * Estimate credits needed for a number of posts
 * @param numberOfPosts - Number of posts to generate
 * @returns Estimated credits needed
 */
export function estimateCreditsForPosts(numberOfPosts: number): number {
  // Conservative estimate: 1 credit per post
  return numberOfPosts;
}

/**
 * Format token usage for logging
 */
export function formatTokenUsage(usage: {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  creditsUsed: number;
}): string {
  return `Tokens: ${usage.totalTokens} (${usage.promptTokens} prompt + ${usage.outputTokens} output) = ${usage.creditsUsed} credits`;
}


