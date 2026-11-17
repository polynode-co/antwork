import { shortsMaxDurationSeconds } from '../common/media-specs'

/**
 * Would YouTube show this video as a Short?
 *
 * There is no Shorts flag in the API: YouTube classifies an upload as a Short
 * when it is vertical or square and no longer than the Shorts limit. The
 * composer preview uses this to draw the Shorts player instead of the 16:9 one,
 * so a vertical reel is not shown pillarboxed in a landscape frame.
 *
 * Unknown dimensions (metadata not loaded yet) read as "not a Short".
 */
export function isYouTubeShortShape(meta: { width: number; height: number; duration: number } | null): boolean {
  if (!meta || !meta.width || !meta.height) return false
  if (meta.width > meta.height) return false
  const max = shortsMaxDurationSeconds('youtube') ?? 180
  // Duration can be unknown (NaN/Infinity on some streams); the shape alone decides then.
  return !Number.isFinite(meta.duration) || meta.duration <= max
}
