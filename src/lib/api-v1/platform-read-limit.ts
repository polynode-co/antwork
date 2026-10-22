import { apiError } from '@/lib/api-v1/errors';
import { rateLimit } from '@/lib/rate-limit';

/**
 * Reads that go to a social platform on the account owner's token: each one
 * spends that account's platform API quota, and an X read bills Antwork per
 * post returned. So a key gets its own, tighter budget for them, beside the
 * general limits every call shares. Per instance, like the burst limit.
 */
export const PLATFORM_READS_PER_WINDOW = 10;
export const PLATFORM_READ_WINDOW_MS = 10 * 60 * 1000;

/** `platform-posts:fetch`'s `maxPosts`: MCP `fetch_platform_posts`'s bounds. */
export const PLATFORM_POSTS_DEFAULT = 10;
export const PLATFORM_POSTS_MAX = 25;

/** Null when the read may go ahead; otherwise the 429 to answer. */
export function platformReadLimited(keyId: string, headers: Record<string, string>): Response | null {
  const limited = rateLimit(`api-v1-platform-read:${keyId}`, PLATFORM_READS_PER_WINDOW, PLATFORM_READ_WINDOW_MS);
  if (limited.allowed) return null;
  return apiError(
    429,
    'rate_limit_error',
    'platform_read_rate_limited',
    `Too many platform reads with this key: at most ${PLATFORM_READS_PER_WINDOW} per 10 minutes. Retry in ${limited.retryAfterSeconds}s.`,
    undefined,
    { ...headers, 'Retry-After': String(limited.retryAfterSeconds) },
  );
}
