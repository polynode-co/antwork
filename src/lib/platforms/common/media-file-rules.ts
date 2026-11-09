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
}

export const DISCORD_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const TELEGRAM_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const BLUESKY_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
/** Instagram feed images: 4:5 portrait to 1.91:1 landscape. */
const INSTAGRAM_MIN_RATIO = 4 / 5;
const INSTAGRAM_MAX_RATIO = 1.91;

export interface MediaFileContext {
  /** An Instagram story, which takes any aspect ratio. */
  instagramStory?: boolean;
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
  problem?: 'frame_rate' | 'resolution';
  figures: Record<string, number>;
}

function sizeCap(platform: string, type: MediaFileItem['type']): { max: number; name: string; what: string } | null {
  if (platform === 'discord') return { max: DISCORD_ATTACHMENT_MAX_BYTES, name: 'Discord', what: 'files' };
  if (platform === 'telegram' && type === 'video') return { max: TELEGRAM_VIDEO_MAX_BYTES, name: 'Telegram', what: 'videos' };
  if (platform === 'bluesky' && type === 'video') return { max: BLUESKY_VIDEO_MAX_BYTES, name: 'Bluesky', what: 'videos' };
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

    if (platform === 'instagram' && !context.instagramStory && item.type === 'image' && f.width && f.height) {
      const ratio = f.width / f.height;
      // A hair of slack: 1080 x 1350 is exactly 4:5, and an export can be a pixel off.
      if (ratio < INSTAGRAM_MIN_RATIO - 0.01 || ratio > INSTAGRAM_MAX_RATIO + 0.01) {
        return {
          error: 'image_aspect_ratio',
          message:
            `This image is ${f.width} x ${f.height} pixels, and Instagram feed posts take images between ` +
            '4:5 (portrait) and 1.91:1 (landscape). Crop it to fit, for example to 1080 x 1350, or post it as a story.',
          mediaUrl: item.url,
          figures: { width: f.width, height: f.height, ratio: Math.round(ratio * 100) / 100, minRatio: INSTAGRAM_MIN_RATIO, maxRatio: INSTAGRAM_MAX_RATIO },
        };
      }
    }
  }
  return null;
}
