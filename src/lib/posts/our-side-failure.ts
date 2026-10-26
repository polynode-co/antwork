import { isXSpendCap } from '@/lib/platforms/common/error-parser';
import type { PlatformError } from '@/types/database';

/**
 * How long a post that failed on our side keeps being retried, from its first
 * such failure. Past it the post stays failed: a launch post published two days
 * late is worse than one the owner reschedules.
 */
export const OUR_SIDE_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * A failure that is Antwork's, not the post's or the account's, and that clears
 * without the user once we fix it: our X app's monthly spend cap
 * (`isXSpendCap`) or its usage cap (402). Every X publish fails
 * the same way until it is raised, so these posts are retried for the owner
 * (`ourSideFailure` on the post, the retry-our-side-failures cron).
 *
 * Narrower than `failureKind === 'ours'` on purpose: TikTok's unaudited-client
 * refusal is ours too, but does not clear on a timer, so retrying it hourly
 * only calls TikTok to hear no.
 */
export function isRecoverableOnOurSide(
  platform: string,
  error: Pick<PlatformError, 'statusCode' | 'errorMessage'>,
): boolean {
  if (platform !== 'x' && platform !== 'twitter') return false;
  return error.statusCode === 402 || isXSpendCap(error.errorMessage || '');
}
