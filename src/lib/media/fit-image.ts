import sharp, { type Sharp } from 'sharp';
import type { ImageRatioRange } from '@/lib/platforms/common/media-file-rules';

/**
 * An image made to fit a platform's aspect-ratio rule (`imageRatioRange`), for
 * `add_media(fit=…)`. An agent that meets `image_aspect_ratio` on Instagram
 * otherwise has to crop and re-upload the slides itself, or gives up.
 *
 * - `crop`: the part of the image with the subject in it, at the nearest ratio
 *   the platform takes. sharp's attention strategy keeps the region with the
 *   most luminance contrast, saturation and skin tone, so a portrait keeps the
 *   people and loses the empty edges. It used to be the exact centre, which cut
 *   the people off the edge of a portrait (#2761).
 *   Nothing is scaled up.
 * - `pad`: the whole image, centred on a canvas of the nearest ratio, the
 *   empty band filled with a blurred, darkened copy of the image itself (the
 *   look Instagram's own app gives a photo that does not fill the frame).
 *
 * The result is a JPEG (Instagram takes nothing else) with the EXIF rotation
 * applied, its long edge at most `MAX_EDGE`. A GIF or a picture with
 * transparency is flattened onto white.
 */

export type FitMode = 'crop' | 'pad';

export const FIT_MODES: readonly FitMode[] = ['crop', 'pad'];

/** Instagram serves images up to 1440 px wide; a little over leaves room for other platforms. */
const MAX_EDGE = 2160;
const JPEG_QUALITY = 90;

/** The ratio inside `range` nearest to `width / height`. */
export function nearestRatio(width: number, height: number, range: ImageRatioRange): number {
  const ratio = width / height;
  return Math.min(range.maxRatio, Math.max(range.minRatio, ratio));
}

/**
 * The pixel size of the fitted image: the crop box inside the source, or the
 * canvas around it, before the `MAX_EDGE` cap.
 */
export function fittedSize(width: number, height: number, target: number, mode: FitMode): { width: number; height: number } {
  const ratio = width / height;
  if (mode === 'crop') {
    // Too wide: keep the height, narrow the width. Too tall: the other way round.
    return ratio > target
      ? { width: Math.max(1, Math.round(height * target)), height }
      : { width, height: Math.max(1, Math.round(width / target)) };
  }
  return ratio > target
    ? { width, height: Math.max(1, Math.round(width / target)) }
    : { width: Math.max(1, Math.round(height * target)), height };
}

export interface FittedImage {
  data: Buffer;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  /** The source's own size, EXIF rotation applied. */
  sourceWidth: number;
  sourceHeight: number;
}

/** Scale `w` x `h` down so the long edge is at most `MAX_EDGE`. */
function capped(w: number, h: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/**
 * `data` fitted to `range`, or null when it already fits (or has no readable
 * size). Throws only on bytes sharp cannot decode.
 */
export async function fitImage(data: Buffer, range: ImageRatioRange, mode: FitMode): Promise<FittedImage | null> {
  // `rotate()` with no angle applies the EXIF orientation, so the fit is of
  // the picture as it displays.
  const upright = await sharp(data, { animated: false }).rotate().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
  const sourceWidth = upright.info.width;
  const sourceHeight = upright.info.height;
  if (!sourceWidth || !sourceHeight) return null;
  const ratio = sourceWidth / sourceHeight;
  if (ratio >= range.minRatio && ratio <= range.maxRatio) return null;

  const target = nearestRatio(sourceWidth, sourceHeight, range);
  const box = fittedSize(sourceWidth, sourceHeight, target, mode);
  const out = capped(box.width, box.height);

  let pipeline: Sharp;
  if (mode === 'crop') {
    // `cover` at the output size crops to its ratio; `attention` picks where.
    // `out` is never larger than the source, so nothing is enlarged.
    pipeline = sharp(upright.data).resize(out.width, out.height, {
      fit: 'cover',
      position: sharp.strategy.attention,
    });
  } else {
    // The canvas holds the source exactly along one side, so the same scale fits it inside.
    const scale = Math.min(out.width / sourceWidth, out.height / sourceHeight);
    const fg = {
      width: Math.min(out.width, Math.max(1, Math.round(sourceWidth * scale))),
      height: Math.min(out.height, Math.max(1, Math.round(sourceHeight * scale))),
    };
    const [background, foreground] = await Promise.all([
      sharp(upright.data).resize(out.width, out.height, { fit: 'cover' }).blur(40).modulate({ brightness: 0.7 }).toBuffer(),
      sharp(upright.data).resize(fg.width, fg.height, { fit: 'fill' }).toBuffer(),
    ]);
    pipeline = sharp(background).composite([{ input: foreground, gravity: 'centre' }]);
  }
  const fitted = await pipeline.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return {
    data: fitted.data,
    mimeType: 'image/jpeg',
    width: fitted.info.width,
    height: fitted.info.height,
    sourceWidth,
    sourceHeight,
  };
}
