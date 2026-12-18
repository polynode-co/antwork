import { parsePlatformError } from '@/lib/platforms/common/error-parser';
import type { TikTokPublishStatus } from './post-url';

/**
 * What became of a TikTok post that was written as published while it still
 * held its publish id (`isTikTokPublishId`). Pure: the refresh that asks
 * TikTok and writes the answer is `resolveTikTokVideo` in
 * metrics-refresh-service.
 *
 * The publish worker polls Get Post Status for five minutes and then stops.
 * What TikTok says afterwards decides the post:
 *
 * - a video id: published, with its link (`resolved`).
 * - `PUBLISH_COMPLETE` and no id: a public video still in moderation keeps
 *   waiting; any other audience never gets an id, so it is simply done
 *   (`settled`).
 * - `FAILED`: TikTok refused the video after the worker stopped looking. The
 *   post is not on TikTok; it fails with TikTok's `fail_reason` (`failed`).
 * - still `PROCESSING_UPLOAD` / `PROCESSING_DOWNLOAD`: TikTok has not taken
 *   the video. Its upload URL lives for one hour, so a publish that has not
 *   left this state after `TIKTOK_PROCESSING_GIVE_UP_MS` never will; TikTok
 *   answers the same for weeks, with every byte received. It fails as
 *   something TikTok never finished, to be published again (`failed`).
 * - anything else: asked again on the next read (`waiting`).
 */

/** Twice the life of TikTok's upload URL; the three-hour early read is the first to act on it. */
export const TIKTOK_PROCESSING_GIVE_UP_MS = 2 * 60 * 60 * 1000;

export const TIKTOK_NEVER_PROCESSED_MESSAGE = 'TikTok did not finish processing the video';

export const TIKTOK_NEVER_PROCESSED_ADVICE =
  'TikTok accepted the upload but never finished processing the video, so it was not published and is not on the ' +
  "TikTok profile. This is on TikTok's side, and your connection is fine: publish it again.";

export type TikTokProcessingOutcome =
  | { kind: 'resolved'; videoId: string }
  | { kind: 'settled' }
  | { kind: 'failed'; reason: 'refused' | 'never_processed'; errorMessage: string; actionableAdvice: string }
  | { kind: 'waiting' };

const STILL_UPLOADING: ReadonlySet<string> = new Set(['PROCESSING_UPLOAD', 'PROCESSING_DOWNLOAD']);

export function tiktokProcessingOutcome(
  status: TikTokPublishStatus,
  opts: {
    /** The audience gets a video id from the API (`TIKTOK_NON_PUBLIC_PRIVACY` says which do not). */
    isPublic: boolean;
    /** When the post was written as published; unknown never gives up. */
    publishedAtMs: number | null;
    nowMs: number;
  },
): TikTokProcessingOutcome {
  if (status.videoId) return { kind: 'resolved', videoId: status.videoId };
  if (status.status === 'PUBLISH_COMPLETE') return opts.isPublic ? { kind: 'waiting' } : { kind: 'settled' };
  if (status.status === 'FAILED') {
    // The publisher's own wording, so the parser's TikTok branches give the
    // same advice as a refusal seen while the worker was still polling.
    const errorMessage = `TikTok upload failed: ${status.failReason || 'Unknown error'}`;
    return {
      kind: 'failed',
      reason: 'refused',
      errorMessage,
      actionableAdvice: parsePlatformError(new Error(errorMessage), 'tiktok').actionableAdvice,
    };
  }
  if (
    status.status &&
    STILL_UPLOADING.has(status.status) &&
    opts.publishedAtMs !== null &&
    opts.nowMs - opts.publishedAtMs >= TIKTOK_PROCESSING_GIVE_UP_MS
  ) {
    return {
      kind: 'failed',
      reason: 'never_processed',
      errorMessage: TIKTOK_NEVER_PROCESSED_MESSAGE,
      actionableAdvice: TIKTOK_NEVER_PROCESSED_ADVICE,
    };
  }
  return { kind: 'waiting' };
}
