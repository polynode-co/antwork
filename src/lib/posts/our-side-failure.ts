import { isXSpendCap, isYouTubeProjectUploadQuota } from '@/lib/platforms/common/error-parser';
import type { PlatformError } from '@/types/database';

/**
 * How long a post that failed on our side keeps being retried, from its first
 * such failure. Past it the post stays failed: a launch post published two days
 * late is worse than one the owner reschedules.
 */
export const OUR_SIDE_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The window for a YouTube upload that waits on our project's daily allowance
 * (`isYouTubeProjectUploadQuota`). Each wait runs to the next midnight Pacific,
 * so this allows about three of them: if the allowance is used up again before
 * a deferred upload gets its turn, it waits for the following reset, and after
 * three days it stays failed for the owner to reschedule.
 */
export const YOUTUBE_QUOTA_RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/** The longest window, which bounds the cron's query. */
export const MAX_OUR_SIDE_RETRY_WINDOW_MS = Math.max(OUR_SIDE_RETRY_WINDOW_MS, YOUTUBE_QUOTA_RETRY_WINDOW_MS);

/** Why the post waits on us; absent on posts marked before kinds existed (X). */
export type OurSideFailureKind = 'youtube_upload_quota';

/**
 * A failure that is Antwork's, not the post's or the account's, and that clears
 * without the user once we fix it: our X app's monthly spend cap
 * (`isXSpendCap`) or its usage cap (402), and our YouTube project's uploads
 * per day (`isYouTubeProjectUploadQuota`), which resets at midnight Pacific. These posts are retried for the owner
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
  if (platform === 'youtube') return isYouTubeProjectUploadQuota(error.errorMessage || '');
  if (platform !== 'x' && platform !== 'twitter') return false;
  return error.statusCode === 402 || isXSpendCap(error.errorMessage || '');
}

/** The kind to stamp on `ourSideFailure`, when the failure has one. */
export function ourSideFailureKind(
  platform: string,
  error: Pick<PlatformError, 'errorMessage'>,
): OurSideFailureKind | null {
  return platform === 'youtube' && isYouTubeProjectUploadQuota(error.errorMessage || '') ? 'youtube_upload_quota' : null;
}

/** How many minutes after midnight Pacific a deferred upload waits, so the reset has certainly happened. */
const RESET_MARGIN_MS = 5 * 60 * 1000;

/**
 * The next midnight in America/Los_Angeles after `now`, plus a margin: when
 * Google resets the project's daily quotas. Worked out from the zone's offset
 * at that moment, so daylight-saving changes are followed.
 */
export function nextPacificMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // Tomorrow's calendar date in Los Angeles, as a UTC midnight to shift.
  const tomorrowUtc = Date.UTC(get('year'), get('month') - 1, get('day') + 1);
  // Los Angeles is UTC-8 or UTC-7; the right one is the one whose local time
  // at the candidate instant reads 00:00.
  for (const offsetHours of [8, 7]) {
    const candidate = new Date(tomorrowUtc + offsetHours * 60 * 60 * 1000);
    const hour = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles', hour: '2-digit', hourCycle: 'h23',
    }).format(candidate);
    if (Number(hour) === 0) return new Date(candidate.getTime() + RESET_MARGIN_MS);
  }
  return new Date(tomorrowUtc + 8 * 60 * 60 * 1000 + RESET_MARGIN_MS);
}

/** When the cron may retry a post of this kind: null means at its next run. */
export function ourSideRetryAfter(kind: OurSideFailureKind | null, now: Date): Date | null {
  return kind === 'youtube_upload_quota' ? nextPacificMidnight(now) : null;
}

/** A Firestore Timestamp (admin or web), a Date or an ISO string, in milliseconds. */
function toMillis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (value && typeof (value as { seconds?: unknown }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

/**
 * When a post that waits for a reset goes out: a YouTube upload waiting on our
 * project's daily allowance (#3065) or held for its paid reserve (#3493). Such
 * a post is stored `failed`, but it is waiting, and every surface says so with
 * this time. Null for any other post, and once its retry window has passed.
 */
export function waitingUntil(
  post: { status?: unknown; ourSideFailure?: unknown },
  now: number = Date.now(),
): Date | null {
  if (post.status !== 'failed') return null;
  const mark = post.ourSideFailure as { kind?: unknown; retryAfter?: unknown; firstAt?: unknown } | null | undefined;
  if (!mark || mark.kind !== 'youtube_upload_quota') return null;
  const at = toMillis(mark.retryAfter);
  if (at === null) return null;
  const first = toMillis(mark.firstAt);
  // The hourly retry stops at the window's end, so a reset past it never comes.
  if (first !== null && !withinOurSideWindow('youtube_upload_quota', first, Math.max(now, at))) return null;
  return new Date(at);
}

/** Whether a marked post is still inside its retry window. */
export function withinOurSideWindow(kind: OurSideFailureKind | null | undefined, firstAtMs: number, nowMs: number): boolean {
  const window = kind === 'youtube_upload_quota' ? YOUTUBE_QUOTA_RETRY_WINDOW_MS : OUR_SIDE_RETRY_WINDOW_MS;
  return nowMs - firstAtMs <= window;
}
