import type { VideoTrackInfo } from './video-metadata';

/**
 * Does this video's picture pass the platform's checks?
 *
 * TikTok refuses a video whose frame rate or resolution it does not take,
 * but only after the whole file is uploaded and processed: the publish
 * status comes back FAILED with `frame_rate_check_failed` or
 * `picture_size_check_failed` (2026-11-04). Both are readable from the file's
 * `moov` box, so a schedule or publish can refuse it before anything is sent.
 *
 * As with duration, a value we could not read is null and never blocks.
 */
interface PictureRule {
  displayName: string;
  minFps: number;
  maxFps: number;
  /** Each side, in pixels. */
  minSide: number;
  maxSide: number;
}

const RULES: Record<string, PictureRule> = {
  // TikTok Content Posting API, video restrictions: 23-60 FPS, 360-4096 px per side.
  tiktok: { displayName: 'TikTok', minFps: 23, maxFps: 60, minSide: 360, maxSide: 4096 },
};

export function hasPictureRule(platform: string): boolean {
  return platform in RULES;
}

export interface PictureProblem {
  kind: 'frame_rate' | 'resolution';
  message: string;
}

export function checkVideoPicture(platform: string, info: VideoTrackInfo | null | undefined): PictureProblem | null {
  const rule = RULES[platform];
  if (!rule || !info) return null;

  // Half a frame of slack each way: an average over the track carries rounding
  // (a 23.976 fps file averages a hair under 24), and refusing it would be our
  // arithmetic, not the platform's rule.
  if (info.fps !== null && (info.fps < rule.minFps - 0.5 || info.fps > rule.maxFps + 0.5)) {
    return {
      kind: 'frame_rate',
      message:
        `This video runs at ${Math.round(info.fps)} frames per second and ${rule.displayName} accepts ` +
        `${rule.minFps} to ${rule.maxFps}. Export it again at 30 fps and attach the new file.`,
    };
  }

  if (info.width !== null && info.height !== null) {
    const small = Math.min(info.width, info.height);
    const large = Math.max(info.width, info.height);
    if (small < rule.minSide || large > rule.maxSide) {
      return {
        kind: 'resolution',
        message:
          `This video is ${Math.round(info.width)} x ${Math.round(info.height)} pixels and ${rule.displayName} ` +
          `accepts ${rule.minSide} to ${rule.maxSide} pixels on each side. Export it again at 1080 x 1920 ` +
          'and attach the new file.',
      };
    }
  }
  return null;
}
