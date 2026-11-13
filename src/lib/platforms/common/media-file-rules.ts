import { formatFileSize } from './media-specs';
import { checkVideoPicture } from './video-picture-check';

/**
 * Rules a platform enforces on the file itself, checked when a post is
 * scheduled or published instead of after the upload.
 *
 * Only rules a publisher cannot fix: Instagram's feed-image aspect ratio (we
 * never crop), file sizes where nothing re-encodes (Discord, Telegram and
 * Bluesky videos), TikTok's frame rate and resolution. Images that a
 * publisher re-encodes to fit (Telegram, Bluesky, Google Business Profile)
 * are not refused here: they publish today.
 *
 * Every fact is optional, and a fact we could not read never blocks.
 */
export interface MediaFacts {
  sizeBytes: number | null;
  /** Pixels as displayed (EXIF rotation applied for images). */
  width: number | null;
  height: number | null;
  fps: number | null;
  /** A video's length, read from its `moov`; with `sizeBytes`, its average bitrate. */
  durationSeconds?: number | null;
  /** A video's codec codes from `stsd` (see `VideoTrackInfo`). */
  videoCodec?: string | null;
  audioCodec?: string | null;
  /** The file stops before its own boxes do: an upload cut off partway. */
  truncated?: boolean;
}

export const DISCORD_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const TELEGRAM_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const BLUESKY_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** Instagram videos (feed, Reels, stories, carousel items): 300 MB. */
export const INSTAGRAM_VIDEO_MAX_BYTES = 300 * 1024 * 1024;
/**
 * Instagram's video bitrate cap, 25 Mbps. Instagram accepts the upload and
 * fails it in processing ("couldn't process this video"), which cannot be
 * retried: on 2026-11-03 to 11-07 a customer's queued carousels of 1080p
 * clips exported at ~120 Mbps failed one by one at publish time. The average
 * we compute (file size over duration) includes audio and container, so the
 * refusal starts a little above the cap.
 */
export const INSTAGRAM_VIDEO_MAX_BITRATE = 25_000_000;
const INSTAGRAM_BITRATE_SLACK = 1.1;
/**
 * Instagram takes H.264 or HEVC video with AAC audio at up to 60 fps (Content
 * Publishing API, video specifications). Anything else uploads, then fails in
 * processing with the same unretryable "couldn't process this video" (three
 * posts in two workspaces on 2026-11-12). Only codes known to be outside the
 * spec are refused; an unfamiliar code is left to Instagram.
 */
const INSTAGRAM_REFUSED_VIDEO_CODECS: Record<string, string> = {
  apch: 'ProRes', apcn: 'ProRes', apcs: 'ProRes', apco: 'ProRes', ap4h: 'ProRes', ap4x: 'ProRes',
  mp4v: 'MPEG-4 Part 2', jpeg: 'Motion JPEG', mjpa: 'Motion JPEG', mjpb: 'Motion JPEG',
  vp08: 'VP8', vp09: 'VP9', av01: 'AV1', 'dvc ': 'DV', dvcp: 'DV', dvpp: 'DV',
};
const INSTAGRAM_REFUSED_AUDIO_CODECS: Record<string, string> = {
  lpcm: 'PCM', sowt: 'PCM', twos: 'PCM', ipcm: 'PCM', fpcm: 'PCM', in24: 'PCM', in32: 'PCM', fl32: 'PCM', fl64: 'PCM',
  alac: 'Apple Lossless', Opus: 'Opus', opus: 'Opus', 'ac-3': 'Dolby Digital', 'ec-3': 'Dolby Digital Plus',
};
const INSTAGRAM_MAX_FPS = 60;
/** Instagram feed images: 4:5 portrait to 1.91:1 landscape. */
const INSTAGRAM_MIN_RATIO = 4 / 5;
const INSTAGRAM_MAX_RATIO = 1.91;

export interface MediaFileContext {
  /** An Instagram story, which takes any aspect ratio. */
  instagramStory?: boolean;
}

/** The image aspect ratios (width / height) a platform's posts take; null where any ratio goes. */
export interface ImageRatioRange {
  minRatio: number;
  maxRatio: number;
  /** As the refusal words it, e.g. `4:5 to 1.91:1`. */
  label: string;
}

/**
 * The aspect-ratio rule for images on `platform`, the one `checkMediaFiles`
 * refuses with and `fitImage` (`src/lib/media/fit-image.ts`) fits to.
 */
export function imageRatioRange(platform: string, context: MediaFileContext = {}): ImageRatioRange | null {
  if (platform === 'instagram' && !context.instagramStory) {
    return { minRatio: INSTAGRAM_MIN_RATIO, maxRatio: INSTAGRAM_MAX_RATIO, label: '4:5 to 1.91:1' };
  }
  return null;
}

/** A hair of slack: 1080 x 1350 is exactly 4:5, and an export can be a pixel off. */
export const RATIO_SLACK = 0.01;

/** Whether a `width` x `height` image is outside `range`. */
export function outsideRatio(width: number, height: number, range: ImageRatioRange): boolean {
  const ratio = width / height;
  return ratio < range.minRatio - RATIO_SLACK || ratio > range.maxRatio + RATIO_SLACK;
}

export interface MediaFileItem {
  url: string;
  type: 'image' | 'video' | 'gif' | 'document' | string | null;
}

export interface MediaFileProblem {
  error: 'video_unsupported' | 'media_too_large' | 'image_aspect_ratio';
  message: string;
  mediaUrl: string;
  /** For `video_unsupported`: which check failed. */
  problem?: 'frame_rate' | 'resolution' | 'bitrate' | 'codec' | 'audio_codec' | 'incomplete';
  figures: Record<string, number>;
}

function sizeCap(platform: string, type: MediaFileItem['type']): { max: number; name: string; what: string } | null {
  if (platform === 'discord') return { max: DISCORD_ATTACHMENT_MAX_BYTES, name: 'Discord', what: 'files' };
  if (platform === 'telegram' && type === 'video') return { max: TELEGRAM_VIDEO_MAX_BYTES, name: 'Telegram', what: 'videos' };
  if (platform === 'bluesky' && type === 'video') return { max: BLUESKY_VIDEO_MAX_BYTES, name: 'Bluesky', what: 'videos' };
  if (platform === 'instagram' && type === 'video') return { max: INSTAGRAM_VIDEO_MAX_BYTES, name: 'Instagram', what: 'videos' };
  return null;
}

/** Which facts are worth reading for this post, so nothing is read for a platform without a rule. */
export function mediaFactsNeeded(platform: string, items: MediaFileItem[], context: MediaFileContext = {}): { any: boolean; imageSize: boolean } {
  const imageSize = platform === 'instagram' && !context.instagramStory && items.some((i) => i.type === 'image');
  const any =
    imageSize ||
    items.some((i) => sizeCap(platform, i.type) !== null) ||
    (platform === 'tiktok' && items.some((i) => i.type === 'video'));
  return { any, imageSize };
}

export function checkMediaFiles(
  platform: string,
  items: MediaFileItem[],
  facts: ReadonlyMap<string, MediaFacts>,
  context: MediaFileContext = {}
): MediaFileProblem | null {
  for (const item of items) {
    const f = facts.get(item.url);
    if (!f) continue;

    // First: a cut-off file fails everywhere, and its size and bitrate say nothing true.
    if (item.type === 'video' && f.truncated) {
      return {
        error: 'video_unsupported',
        message:
          'This video file is incomplete: it stops partway, so the upload was probably cut off. ' +
          'Upload the file again, then attach the new copy.',
        mediaUrl: item.url,
        problem: 'incomplete',
        figures: f.sizeBytes ? { sizeBytes: f.sizeBytes } : {},
      };
    }

    const cap = sizeCap(platform, item.type);
    if (cap && f.sizeBytes !== null && f.sizeBytes > cap.max) {
      return {
        error: 'media_too_large',
        message: `${cap.name} takes ${cap.what} up to ${formatFileSize(cap.max)}, and this one is ${formatFileSize(f.sizeBytes)}. Use a smaller or shorter file.`,
        mediaUrl: item.url,
        figures: { sizeBytes: f.sizeBytes, maxSizeBytes: cap.max },
      };
    }

    if (platform === 'tiktok' && item.type === 'video') {
      const picture = checkVideoPicture('tiktok', f);
      if (picture) {
        return {
          error: 'video_unsupported',
          message: picture.message,
          mediaUrl: item.url,
          problem: picture.kind,
          figures:
            picture.kind === 'frame_rate'
              ? { fps: Math.round((f.fps ?? 0) * 100) / 100 }
              : { width: f.width ?? 0, height: f.height ?? 0 },
        };
      }
    }

    if (platform === 'instagram' && item.type === 'video' && f.sizeBytes && f.durationSeconds) {
      const bitrate = (f.sizeBytes * 8) / f.durationSeconds;
      if (bitrate > INSTAGRAM_VIDEO_MAX_BITRATE * INSTAGRAM_BITRATE_SLACK) {
        const mbps = Math.round(bitrate / 1_000_000);
        return {
          error: 'video_unsupported',
          message:
            `This video is about ${mbps} Mbps, and Instagram takes videos up to 25 Mbps: it would accept the upload ` +
            'and then fail to process it. Re-export it as an MP4 (H.264, AAC audio) at a lower bitrate, for ' +
            'example 8 to 15 Mbps, and attach it again.',
          mediaUrl: item.url,
          problem: 'bitrate',
          figures: { bitrateMbps: mbps, maxBitrateMbps: INSTAGRAM_VIDEO_MAX_BITRATE / 1_000_000 },
        };
      }
    }

    if (platform === 'instagram' && item.type === 'video') {
      const problem = instagramVideoFormatProblem(item.url, f);
      if (problem) return problem;
    }

    const range = imageRatioRange(platform, context);
    if (range && item.type === 'image' && f.width && f.height) {
      const ratio = f.width / f.height;
      if (outsideRatio(f.width, f.height, range)) {
        return {
          error: 'image_aspect_ratio',
          message:
            `This image is ${f.width} x ${f.height} pixels, and Instagram feed posts take images between ` +
            '4:5 (portrait) and 1.91:1 (landscape). Crop it to fit, for example to 1080 x 1350, or post it as a story.',
          mediaUrl: item.url,
          figures: { width: f.width, height: f.height, ratio: Math.round(ratio * 100) / 100, minRatio: range.minRatio, maxRatio: range.maxRatio },
        };
      }
    }
  }
  return null;
}

const REEXPORT = 'Re-export it as an MP4 (H.264 video, AAC audio, 30 fps) and attach it again.';

function instagramVideoFormatProblem(mediaUrl: string, f: MediaFacts): MediaFileProblem | null {
  const video = f.videoCodec ? INSTAGRAM_REFUSED_VIDEO_CODECS[f.videoCodec] : undefined;
  if (video) {
    return {
      error: 'video_unsupported',
      message: `This video is encoded as ${video}, and Instagram only processes H.264 or HEVC video. ${REEXPORT}`,
      mediaUrl,
      problem: 'codec',
      figures: {},
    };
  }
  const audio = f.audioCodec ? INSTAGRAM_REFUSED_AUDIO_CODECS[f.audioCodec] : undefined;
  if (audio) {
    return {
      error: 'video_unsupported',
      message: `This video's sound is ${audio}, and Instagram only processes AAC audio. ${REEXPORT}`,
      mediaUrl,
      problem: 'audio_codec',
      figures: {},
    };
  }
  // Half a frame of slack, as in video-picture-check: 60 fps averages a hair over 60.
  if (f.fps !== null && f.fps > INSTAGRAM_MAX_FPS + 0.5) {
    return {
      error: 'video_unsupported',
      message: `This video runs at ${Math.round(f.fps)} frames per second, and Instagram takes up to 60. ${REEXPORT}`,
      mediaUrl,
      problem: 'frame_rate',
      figures: { fps: Math.round(f.fps * 100) / 100, maxFps: INSTAGRAM_MAX_FPS },
    };
  }
  return null;
}
