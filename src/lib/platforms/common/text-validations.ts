/**
 * Platform Text Validation
 * Centralized validation for text content across all social media platforms
 */

export type Platform = 
  | 'x' 
  | 'linkedin' 
  | 'facebook' 
  | 'threads' 
  | 'instagram' 
  | 'youtube' 
  | 'tiktok' 
  | 'pinterest' 
  | 'reddit';

/**
 * Maximum character limits for text content per platform
 * Based on official platform API documentation and current limits (2024)
 */
export const PLATFORM_TEXT_LIMITS: Record<Platform, number> = {
  x: 280, // X (Twitter) - 280 characters
  linkedin: 3000, // LinkedIn - 3000 characters
  facebook: 63206, // Facebook - 63,206 characters (very high limit)
  threads: 500, // Threads - 500 characters
  instagram: 2200, // Instagram - 2,200 characters
  youtube: 5000, // YouTube - 5,000 characters for descriptions
  tiktok: 2200, // TikTok - 2,200 characters
  pinterest: 800, // Pinterest - 800 characters for descriptions
  reddit: 40000, // Reddit - 40,000 characters
} as const;

/**
 * Validation result for text content
 */
export interface TextValidationResult {
  valid: boolean;
  error?: string;
  characterCount: number;
  maxLength: number;
  remaining: number;
}

/**
 * Validate text content for a specific platform
 * @param platform - The platform to validate for
 * @param text - The text content to validate
 * @returns Validation result with details
 */
export function validateTextForPlatform(
  platform: Platform,
  text: string | null | undefined
): TextValidationResult {
  const textToValidate = text?.trim() || '';
  const maxLength = PLATFORM_TEXT_LIMITS[platform];
  const characterCount = textToValidate.length;
  const remaining = maxLength - characterCount;
  const valid = characterCount <= maxLength;

  let error: string | undefined;
  if (!valid) {
    error = `${platform.charAt(0).toUpperCase() + platform.slice(1)} posts must be at most ${maxLength} characters long. Your post is ${characterCount} characters.`;
  }

  return {
    valid,
    error,
    characterCount,
    maxLength,
    remaining,
  };
}

/**
 * Validate text content for multiple platforms
 * @param platforms - Array of platforms to validate for
 * @param text - The text content to validate
 * @returns Map of platform to validation result
 */
export function validateTextForPlatforms(
  platforms: Platform[],
  text: string | null | undefined
): Record<Platform, TextValidationResult> {
  const results: Partial<Record<Platform, TextValidationResult>> = {};
  
  for (const platform of platforms) {
    results[platform] = validateTextForPlatform(platform, text);
  }
  
  return results as Record<Platform, TextValidationResult>;
}

/**
 * Get the maximum character limit for a platform
 * @param platform - The platform
 * @returns Maximum character limit
 */
export function getPlatformTextLimit(platform: Platform): number {
  return PLATFORM_TEXT_LIMITS[platform];
}

/**
 * Check if text is valid for a platform (throws error if invalid)
 * @param platform - The platform to validate for
 * @param text - The text content to validate
 * @throws Error if text exceeds platform limit
 */
export function assertTextValidForPlatform(
  platform: Platform,
  text: string | null | undefined
): void {
  const validation = validateTextForPlatform(platform, text);
  if (!validation.valid) {
    throw new Error(validation.error || `Text exceeds ${platform} character limit`);
  }
}


