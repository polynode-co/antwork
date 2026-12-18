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
 * - `PUBLISH_COMPLETE` and no id: any audience but public never gets an id,
 *   so it is simply done (`settled`). A public video still in moderation
 *   keeps waiting, for `TIKTOK_MODERATION_GIVE_UP_MS`. TikTok gives no other
 *   answer for a public video its moderation kept back or limited to the creator,
 *   so one with no id after that is not on the public profile, and fails
 *   saying so instead of reading as processing for good (`failed`).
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

/**
 * How long a public video TikTok took (`PUBLISH_COMPLETE`) may wait for its
 * id. Moderation usually takes minutes; the first refresh past this is a
 * 6-hourly run, so the owner hears within about a day and a quarter.
 */
export const TIKTOK_MODERATION_GIVE_UP_MS = 24 * 60 * 60 * 1000;

export const TIKTOK_NOT_MADE_PUBLIC_MESSAGE = 'TikTok did not make the video public';

export const TIKTOK_NOT_MADE_PUBLIC_ADVICE =
  'TikTok accepted the video but had not made it public a day later, so it has no link and is not on the public ' +
  'TikTok profile. TikTok may have kept it back in moderation or shown it only to you: look for it in the TikTok app ' +
  '(your profile, or a notice in your inbox) before publishing it again, so it does not go out twice.';

export type TikTokProcessingOutcome =
  | { kind: 'resolved'; videoId: string }
  | { kind: 'settled' }
  | {
      kind: 'failed';
      reason: 'refused' | 'never_processed' | 'not_made_public';
      errorMessage: string;
      actionableAdvice: string;
    }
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
  if (status.status === 'PUBLISH_COMPLETE') {
    if (!opts.isPublic) return { kind: 'settled' };
    if (opts.publishedAtMs !== null && opts.nowMs - opts.publishedAtMs >= TIKTOK_MODERATION_GIVE_UP_MS) {
      return {
        kind: 'failed',
        reason: 'not_made_public',
        errorMessage: TIKTOK_NOT_MADE_PUBLIC_MESSAGE,
        actionableAdvice: TIKTOK_NOT_MADE_PUBLIC_ADVICE,
      };
    }
    return { kind: 'waiting' };
  }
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
