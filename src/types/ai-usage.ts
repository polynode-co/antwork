/**
 * AI Usage and Token Tracking Types
 */

/**
 * Token usage metadata from AI generation
 */
export interface TokenUsage {
  promptTokens: number;      // Input/prompt tokens consumed
  outputTokens: number;       // Output/completion tokens generated
  totalTokens: number;        // Total tokens (prompt + output)
  creditsUsed: number;        // AI credits deducted (based on TOKENS_PER_CREDIT)
  generatedAt?: Date;         // When this generation occurred
  modelVersion?: string;      // AI model used (e.g., "gemini-3-flash-preview")
}

/**
 * AI generation result with token tracking
 */
export interface AIGenerationResult {
  success: boolean;
  content: string;
  tokenUsage: TokenUsage;
  postNumber?: number;
  contentAngle?: string;
  hookStyle?: string;
}

/**
 * Aggregated AI usage statistics for a user
 */
export interface AIUsageStats {
  userId: string;
  period: 'current' | 'previous' | 'all-time';
  totalGenerations: number;
  totalCreditsUsed: number;
  totalTokens: number;
  averageTokensPerGeneration: number;
  averageCreditsPerGeneration: number;
  startDate: Date;
  endDate: Date;
}

/**
 * AI credit transaction record (for detailed tracking)
 */
export interface AICreditTransaction {
  id: string;
  userId: string;
  workspaceId?: string;
  campaignId?: string;
  postId?: string;
  type: 'generation' | 'refund' | 'adjustment' | 'reset';
  creditsUsed: number;
  tokenUsage?: TokenUsage;
  description?: string;
  createdAt: Date;
}


