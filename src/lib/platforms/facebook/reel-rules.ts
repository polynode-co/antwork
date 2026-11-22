import type { MediaType } from '../common/media-specs';

/**
 * What a Facebook Reel takes, from Meta's Reels Publishing API
 * (https://developers.facebook.com/docs/video-api/guides/reels-publishing,
 * checked 2026-11-22): one 9:16 video, 3 to 90 seconds, published to a Page
 * with the same permissions as a feed post (#3217).
 *
 * No server imports: the composer, the readiness checks and the publisher all
 * read these.
 */

export const FACEBOOK_REEL_MAX_VIDEO_SECONDS = 90;
export const FACEBOOK_REEL_MIN_VIDEO_SECONDS = 3;

/** Meta's cap on reels published through the API, per Page, per rolling 24 hours. */
export const FACEBOOK_REEL_DAILY_LIMIT = 30;

/**
 * The refusal for a reel whose attachments are not exactly one video, or null.
 * `types` is each attachment's kind, null where it is not known.
 */
export function reelMediaProblem(types: ReadonlyArray<MediaType | null>): string | null {
  if (types.length === 0) {
    return 'A Facebook Reel needs one vertical video (9:16, 3 to 90 seconds). Attach one, or switch this post to a feed post.';
  }
  if (types.length > 1) {
    return (
      `A Facebook Reel is one video, and this post has ${types.length} files. ` +
      'Keep one video, or switch this post to a feed post.'
    );
  }
  // An attachment of unknown kind is left to the publisher, which reads the file.
  if (types[0] !== null && types[0] !== 'video') {
    return 'A Facebook Reel is a video, and this post has a photo. Attach a vertical video, or switch this post to a feed post.';
  }
  return null;
}

/** The refusal for a reel video outside 3 to 90 seconds, or null (also when the length is unknown). */
export function reelDurationProblem(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null;
  // A second of slack either way: container durations carry rounding.
  if (seconds > FACEBOOK_REEL_MAX_VIDEO_SECONDS + 1) {
    return (
      `This video is ${Math.round(seconds)} seconds long, and a Facebook Reel can be at most ` +
      `${FACEBOOK_REEL_MAX_VIDEO_SECONDS}. Trim it, or switch this post to a feed post.`
    );
  }
  if (seconds < FACEBOOK_REEL_MIN_VIDEO_SECONDS - 0.1) {
    return (
      `This video is under ${FACEBOOK_REEL_MIN_VIDEO_SECONDS} seconds, and a Facebook Reel must be at least ` +
      `${FACEBOOK_REEL_MIN_VIDEO_SECONDS}. Use a longer video.`
    );
  }
  return null;
}
