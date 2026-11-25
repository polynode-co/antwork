/**
 * Platform Text Validation
 * Centralized validation for text content across all social media platforms.
 *
 * The limits themselves live in `platform-rules.json` alongside the media
 * specs — see that file's header in `media-specs.ts` for why, and how to
 * regenerate the agent-service copy after editing.
 */

import rules from './platform-rules.json';
import { hasWeightedCount, weightedLength } from './weighted-count';

export type Platform =
  | 'x' 
  | 'linkedin' 
  | 'facebook' 
  | 'threads' 
  | 'instagram' 
  | 'youtube' 
  | 'tiktok' 
  | 'pinterest'
  | 'bluesky'
  | 'discord'
  | 'mastodon'
  | 'telegram'
  | 'google_business'
  | 'slack';

/**
 * Maximum character limits for text content per platform.
 *
 * No cast needed here, unlike PLATFORM_SPECS: the JSON's keys are statically
 * known and its values infer as `number`, so dropping a platform from the JSON
 * is still a compile error.
 *
 * Two of these are the limit on a field that is NOT the post body:
 *  - youtube is the DESCRIPTION limit. The title cap is 100 and the publisher
 *    derives it from the same text (youtube/publisher.ts).
 *  - pinterest is the pin DESCRIPTION limit; the pin title cap is 100.
 * X's 280 is weighted, not counted — URLs cost 23, emoji and CJK cost 2. That
 * is applied by `weightedLength`, which `validateTextForPlatform` runs for
 * every platform (a no-op for the ones that count code points).
 */
export const PLATFORM_TEXT_LIMITS: Record<Platform, number> = rules.textLimits;

/**
 * A lower limit that applies when the post carries media, keyed by platform.
 *
 * Telegram only: a text message takes 4096 characters, but a photo, video or
 * album caption 1024. The text is never split into a caption plus a follow-up
 * message, so a post with media is held to the caption limit everywhere the
 * text limit is checked.
 */
export const CAPTION_LIMITS: Partial<Record<Platform, number>> = rules.captionLimits;

/**
 * The higher limit a platform gives an account with a paid subscription.
 *
 * X only: an account with an X subscription (Basic, Premium or Premium+) can
 * post up to 25,000 weighted characters through POST /2/tweets (X API
 * changelog, 2024-08-20); every other account stays at 280. The account's
 * tier is X's `subscription_type`, read at connect and on the daily follower
 * read and stored as `xSubscriptionType` (`x/subscription.ts`).
 */
export const SUBSCRIBER_TEXT_LIMITS: Partial<Record<Platform, number>> = rules.subscriberTextLimits;

/** X's `subscription_type` values that may post long: any tier but `None`. */
export function isXSubscriber(subscriptionType: unknown): boolean {
  if (typeof subscriptionType !== 'string') return false;
  const tier = subscriptionType.trim().toLowerCase();
  return tier !== '' && tier !== 'none';
}

/**
 * How long X's own refusal of a long post (`xLongPostRefusedAt`) holds an
 * account to 280 while its stored tier still says subscriber. The daily read
 * lifts it sooner when the tier changes (`recordXSubscription`); past this a
 * resubscribed account gets its long posts back at the cost of at most one
 * more refusal.
 */
export const X_LONG_POST_REFUSAL_HOLD_MS = 30 * 24 * 60 * 60 * 1000;

/** Milliseconds from a Firestore Timestamp (admin or serialized), Date, ISO string or number. */
function millisOf(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  if (value instanceof Date) return value.getTime();
  const v = value as { toMillis?: () => number; seconds?: unknown; _seconds?: unknown };
  if (typeof v.toMillis === 'function') return v.toMillis();
  const seconds = typeof v.seconds === 'number' ? v.seconds : typeof v._seconds === 'number' ? v._seconds : null;
  return seconds === null ? null : seconds * 1000;
}

/** True while X's refusal of a long post from this account (`xLongPostRefusedAt`) holds it to 280. */
export function isXLongPostHeld(refusedAt: unknown, now = Date.now()): boolean {
  const ms = millisOf(refusedAt);
  return ms !== null && now - ms < X_LONG_POST_REFUSAL_HOLD_MS;
}

/**
 * The account's own text limit, or undefined for the platform's static one:
 * Mastodon's server limit (`maxCharacters`) and X's subscriber limit. X's own
 * refusal of a long post outranks the stored tier (`isXLongPostHeld`, #3415).
 */
export function accountTextLimit(
  platform: string | null | undefined,
  account: { maxCharacters?: unknown; xSubscriptionType?: unknown; xLongPostRefusedAt?: unknown } | null | undefined
): number | undefined {
  if (!account) return undefined;
  const p = (platform || '').toLowerCase();
  if (p === 'mastodon' && typeof account.maxCharacters === 'number' && account.maxCharacters > 0) {
    return account.maxCharacters;
  }
  if (p === 'x' && isXSubscriber(account.xSubscriptionType) && !isXLongPostHeld(account.xLongPostRefusedAt)) {
    return SUBSCRIBER_TEXT_LIMITS.x;
  }
  return undefined;
}

/** The limit the post's text is held to: the caption limit when it has media. */
export function textLimitFor(platform: Platform, hasMedia = false): number {
  return (hasMedia ? CAPTION_LIMITS[platform] : undefined) ?? PLATFORM_TEXT_LIMITS[platform];
}

/**
 * Platforms whose post title is DERIVED from the post body, and the cap that
 * title is subject to.
 *
 * Only YouTube: `youtube/publisher.ts` uses `post.content.text` as both
 * `snippet.title` (100 chars) and `snippet.description` (5000), so the first
 * 100 characters of a post become the video's title and the author is never
 * told. Pinterest and TikTok have title fields too, but Pinterest's comes from
 * `platformMetadata.pinTitle` and TikTok's IS the caption, so neither silently
 * reinterprets the body.
 */
export const DERIVED_TITLE_LIMITS: Partial<Record<Platform, number>> = rules.derivedTitleLimits;

export interface DerivedTitleWarning {
  limit: number;
  title: string;
  characterCount: number;
}

/**
 * Warn when a platform will cut a title out of the post body.
 *
 * Returns null when the platform derives no title, or when the whole body fits
 * inside it. Not an error: the post publishes either way. It exists so the
 * truncation is visible at compose time and in MCP tool results, instead of
 * being discovered on the platform afterwards.
 */
export function getDerivedTitleWarning(
  platform: Platform,
  text: string | null | undefined
): DerivedTitleWarning | null {
  const limit = DERIVED_TITLE_LIMITS[platform];
  if (!limit) return null;

  const trimmed = text?.trim() || '';
  if (trimmed.length <= limit) return null;

  return { limit, title: trimmed.slice(0, limit), characterCount: trimmed.length };
}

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
  text: string | null | undefined,
  /**
   * The account's own limit (`accountTextLimit`): a Mastodon server's
   * `max_characters`, or 25,000 for an X account with a subscription.
   */
  accountLimit?: number,
  options: { hasMedia?: boolean } = {}
): TextValidationResult {
  const textToValidate = text?.trim() || '';
  // A server's own limit (Mastodon) wins; otherwise the static one, which a
  // caption on media can lower (Telegram's 1024).
  const staticLimit = textLimitFor(platform, options.hasMedia);
  const maxLength = accountLimit && accountLimit > 0 ? accountLimit : staticLimit;
  const isCaptionLimit = maxLength === staticLimit && staticLimit < PLATFORM_TEXT_LIMITS[platform];
  // Weighted for X, plain code points everywhere else — see weighted-count.ts.
  // Routing it through here means the compose bar, posts/create, posts/update
  // and the publishers all get the right number without changing a call site.
  const characterCount = weightedLength(platform, textToValidate);
  const remaining = maxLength - characterCount;
  const valid = characterCount <= maxLength;

  let error: string | undefined;
  if (!valid) {
    const name = platform === 'google_business' ? 'Google Business Profile' : platform.charAt(0).toUpperCase() + platform.slice(1);
    error = isCaptionLimit
      ? `${name} captions on a post with media must be at most ${maxLength} characters long. Your post is ${characterCount} characters.`
      : `${name} posts must be at most ${maxLength} characters long. Your post is ${characterCount} characters.`;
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
  text: string | null | undefined,
  accountLimit?: number,
  options: { hasMedia?: boolean } = {}
): void {
  const validation = validateTextForPlatform(platform, text, accountLimit, options);
  if (!validation.valid) {
    throw new Error(validation.error || `Text exceeds ${platform} character limit`);
  }
}



/**
 * A hard cap the compose textarea may enforce by plain length (`maxLength`),
 * or `undefined` for none.
 *
 * Only platforms that count characters contribute. X counts by weight, where a
 * 120-character link costs 23, so capping its text at 280 characters cut off
 * posts X would accept; its limit is left to the validation bar, which counts
 * it properly and blocks an over-limit post. With no targets at all the
 * fallback applies, as before.
 */
export function plainTextHardCap(
  platforms: readonly string[],
  fallback: number,
): number | undefined {
  if (platforms.length === 0) return fallback;
  const plain = platforms.filter(p => !hasWeightedCount(p));
  if (plain.length === 0) return undefined;
  return plain.reduce(
    (min, p) => Math.min(min, PLATFORM_TEXT_LIMITS[p as Platform] || fallback),
    fallback,
  );
}
