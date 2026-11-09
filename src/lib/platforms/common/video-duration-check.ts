import { getPlatformSpecs } from './media-specs';
import { readVideoDurationSeconds, formatDuration } from './video-metadata';

/**
 * Is this video longer than the platform allows?
 *
 * There are two ways to ask, and they differ only in where the number comes
 * from:
 *
 *   `checkDurationSeconds` — you already know the length. This is the
 *     PRE-publish path: the browser read it off the file at attach time, or we
 *     stored it on the media doc at upload, so nothing has to be downloaded to
 *     ask the question.
 *
 *   `checkVideoDuration` — you hold the bytes and nothing else. This is the
 *     publish-time path inside the publishers, and it stays as a backstop for
 *     media that predates duration capture.
 *
 * Both return an error message or null, and both share one rule and one
 * sentence so the composer, MCP and the publisher cannot phrase the same
 * refusal three ways.
 *
 * THE IMPORTANT PART IS WHAT THEY RETURN WHEN UNSURE. A duration we could not
 * read is `null`, and null never blocks. Refusing a valid video because our
 * parser did not recognise its container would be worse than the late
 * rejection this replaces.
 *
 * `overrideMaxSeconds` exists for TikTok, whose cap is per creator and comes
 * from `creator_info/query` rather than from any table we hold.
 */
export interface DurationCheckOptions {
  /** TikTok's per-creator cap, when we have asked for it. */
  overrideMaxSeconds?: number | null;
  displayName?: string;
}

/**
 * The platform's cap in seconds, or null when it has none we enforce.
 *
 * Exported because the pre-publish callers need to decide whether measuring is
 * worth it at all — there is no point reading a duration for LinkedIn's
 * 30-minute ceiling.
 */
export function maxDurationSecondsFor(
  platform: string,
  overrideMaxSeconds?: number | null
): number | null {
  const specMax = getPlatformSpecs(platform)?.mediaTypes.video?.maxDurationSeconds;
  return overrideMaxSeconds ?? specMax ?? null;
}

/**
 * Compare a known duration against the platform cap.
 *
 * `seconds` of null means "we could not measure it" and returns null — see the
 * module header. Callers must not substitute 0 for unknown.
 */
export function checkDurationSeconds(
  platform: string,
  seconds: number | null | undefined,
  options: DurationCheckOptions = {}
): string | null {
  const max = maxDurationSecondsFor(platform, options.overrideMaxSeconds);
  if (!max) return null;
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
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

/** The platform's floor in seconds, or null when it has none we enforce. */
export function minDurationSecondsFor(platform: string): number | null {
  return getPlatformSpecs(platform)?.mediaTypes.video?.minDurationSeconds ?? null;
}

/**
 * Compare a known duration against the platform floor (Instagram: 3 seconds,
 * for a Reel, a carousel video and a story alike). Unknown is null, as above.
 * A tenth of a second of slack for container rounding: a 2.97s cut is ours to
 * round, a 2s one is not.
 */
export function checkDurationTooShort(
  platform: string,
  seconds: number | null | undefined,
  options: Pick<DurationCheckOptions, 'displayName'> = {}
): string | null {
  const min = minDurationSecondsFor(platform);
  if (!min) return null;
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  if (seconds >= min - 0.1) return null;

  const name = options.displayName || getPlatformSpecs(platform)?.displayName || platform;
  return (
    `This video is ${seconds.toFixed(1)}s long and ${name} needs at least ` +
    `${formatDuration(min)}. Use a longer cut before publishing.`
  );
}

/**
 * Refuse an over-length video from its bytes.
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
  options: DurationCheckOptions = {}
): string | null {
  if (!maxDurationSecondsFor(platform, options.overrideMaxSeconds)) return null;

  const seconds = readVideoDurationSeconds(buffer);
  if (seconds === null) {
    // Unknown length. Say so in the logs — a platform-side duration rejection
    // after this point is the signal that the parser needs a container it does
    // not yet read (WebM, most likely).
    console.log(`[${platform}] Could not read video duration; skipping the length check.`);
    return null;
  }

  return checkDurationSeconds(platform, seconds, options);
}
