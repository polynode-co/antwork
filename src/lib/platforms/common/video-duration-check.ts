import { getPlatformSpecs } from './media-specs';
import { readVideoDurationSeconds, formatDuration } from './video-metadata';

/**
 * Refuse an over-length video before uploading it.
 *
 * Reads the duration out of the container and compares it against the
 * platform's cap from `platform-rules.json`. Returns an error message, or null
 * when the video is fine — or when its length could not be determined, which
 * is the case that matters most: an unreadable container must not block a
 * publish that would have succeeded. We only ever refuse on a number we
 * actually read.
 *
 * `overrideMaxSeconds` exists for TikTok, whose cap is per creator and comes
 * from `creator_info/query` rather than from any table we hold.
 *
 * Called from TikTok, YouTube and X, which upload the bytes and therefore
 * already hold the buffer. NOT called from Instagram, Threads, Facebook or
 * Pinterest: those hand the platform a URL and fetch it server-side, so the
 * video never enters this process (`if (!isVideo)` gates the download in each).
 * Checking there would mean downloading a video purely to measure it, which
 * costs more than the late rejection it saves — their caps are 5 to 15 minutes,
 * far looser than X's 140 seconds or YouTube's 3-minute Shorts cutoff.
 */
export function checkVideoDuration(
  platform: string,
  buffer: Buffer,
  options: { overrideMaxSeconds?: number | null; displayName?: string } = {}
): string | null {
  const specMax = getPlatformSpecs(platform)?.mediaTypes.video?.maxDurationSeconds;
  const max = options.overrideMaxSeconds ?? specMax;
  if (!max) return null;

  const seconds = readVideoDurationSeconds(buffer);
  if (seconds === null) {
    // Unknown length. Say so in the logs — a platform-side duration rejection
    // after this point is the signal that the parser needs a container it does
    // not yet read (WebM, most likely).
    console.log(`[${platform}] Could not read video duration; skipping the length check.`);
    return null;
  }

  // A second of slack. Container durations carry rounding, and refusing a
  // 140.02s video against a 140s cap would be our arithmetic, not the
  // platform's rule.
  if (seconds <= max + 1) return null;

  const name = options.displayName || getPlatformSpecs(platform)?.displayName || platform;
  return (
    `This video is ${formatDuration(seconds)} long and ${name} accepts up to ` +
    `${formatDuration(max)}. Trim it before publishing.`
  );
}
