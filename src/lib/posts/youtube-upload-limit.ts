import { isYouTubeUploadLimit } from '@/lib/platforms/common/error-parser';

/**
 * How long a retry of a post refused by the YouTube **channel's** daily upload
 * limit (`isYouTubeUploadLimit`) is held back, from that failure. YouTube does
 * not say when the limit clears; the parser's advice tells the owner to send
 * it at least 24 hours after the latest uploads, so that is the hold.
 */
export const YOUTUBE_UPLOAD_LIMIT_HOLD_MS = 24 * 60 * 60 * 1000;

/** The code every retry surface refuses with: web, MCP `publish_post`, REST and Slack. */
export const YOUTUBE_UPLOAD_LIMIT_CODE = 'youtube_upload_limit';

export interface YouTubeUploadLimitHold {
  /** When the post met the limit. */
  failedAt: Date;
  /** The earliest time to schedule it for: 24 hours after `failedAt`. */
  earliestAt: Date;
  /** The parser's advice for the failure, as stored on the post. */
  advice: string;
}

type Json = Record<string, unknown>;

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * The hold on retrying this failed post, or null when a retry may go to
 * YouTube. A post whose last failure is the channel's upload limit, less than
 * 24 hours old, fails the same way if sent again: on 2026-11-25 three videos
 * of one channel were retried by hand within minutes and failed each time.
 *
 * The failure's time is the `failedAt` the publish worker stamps on the
 * platform entry; a post that failed before it existed falls back to the
 * post's `updatedAt`, which the same write set.
 */
export function youtubeUploadLimitHold(post: Json, now: Date = new Date()): YouTubeUploadLimitHold | null {
  if (post.platform !== 'youtube' || post.status !== 'failed') return null;
  const entry = (post.platformStatus as Json | undefined)?.youtube;
  if (!entry || typeof entry !== 'object') return null;
  const error = entry as Json;
  if (error.status !== 'failed' || !isYouTubeUploadLimit(String(error.errorMessage ?? ''))) return null;

  const failedAt = toDate(error.failedAt) ?? toDate(post.updatedAt);
  if (!failedAt) return null;
  const earliestAt = new Date(failedAt.getTime() + YOUTUBE_UPLOAD_LIMIT_HOLD_MS);
  if (now >= earliestAt) return null;
  return { failedAt, earliestAt, advice: String(error.actionableAdvice ?? '') };
}

/** The time a web Schedule offers: a minute past the hold's end, so it is never a hair inside it. */
export function uploadLimitScheduleTime(earliest: Date): Date {
  return new Date(earliest.getTime() + 60_000);
}

/** `2026-11-26 14:05 UTC`: the time in a sentence that is read by people and models in any zone. */
function utcStamp(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** The refusal's sentence: the advice, then the earliest time to schedule it for. */
export function youtubeUploadLimitMessage(hold: YouTubeUploadLimitHold): string {
  const advice = hold.advice.trim() || 'YouTube limits how many videos a channel can upload in a day, and this channel has reached it.';
  return (
    `${advice} Sending it again now fails the same way, so it was not retried. ` +
    `Schedule it for ${utcStamp(hold.earliestAt)} or later.`
  );
}

/**
 * The coded refusal body the agent's route and the REST API answer with. The
 * agent relays it as the tool result; `earliestScheduledFor` is the time to
 * hand `schedule_post`.
 */
export function youtubeUploadLimitRefusal(hold: YouTubeUploadLimitHold, postId: string): Json {
  return {
    error: YOUTUBE_UPLOAD_LIMIT_CODE,
    message: youtubeUploadLimitMessage(hold),
    earliestScheduledFor: hold.earliestAt.toISOString(),
    postId,
  };
}
