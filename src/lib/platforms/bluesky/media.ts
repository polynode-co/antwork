import sharp from 'sharp';

/**
 * Bluesky's blob limit for an image: 1,000,000 bytes, decimal, per image.
 *
 * Far below a phone photo, so the composer accepts images up to Antwork's own
 * upload cap and they are re-encoded here at publish. The longest side is held
 * to 2000px, which is what the Bluesky app itself uploads.
 */
export const BLUESKY_IMAGE_MAX_BYTES = 1_000_000;
const MAX_SIDE = 2000;
const FALLBACK_SIDES = [1600, 1200];
const QUALITIES = [85, 75, 65, 55];

export interface PreparedImage {
  buffer: Buffer;
  mimeType: string;
  aspectRatio?: { width: number; height: number };
}

const PASSTHROUGH_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * An image Bluesky will take: at most 1,000,000 bytes and 2000px a side.
 *
 * Returned untouched when it already fits. Otherwise JPEG at falling quality,
 * then smaller sides. Null when nothing gets it under the limit, which for a
 * real photo does not happen; the caller refuses the post rather than
 * publishing without the image.
 */
export async function prepareImageForBluesky(buffer: Buffer, contentType: string): Promise<PreparedImage | null> {
  const meta = await sharp(buffer).metadata();
  // EXIF orientation 5-8 swaps the sides as displayed.
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = (rotated ? meta.height : meta.width) ?? 0;
  const height = (rotated ? meta.width : meta.height) ?? 0;
  const aspectRatio = width > 0 && height > 0 ? { width, height } : undefined;

  if (
    buffer.length <= BLUESKY_IMAGE_MAX_BYTES &&
    PASSTHROUGH_TYPES.has(contentType) &&
    Math.max(width, height) <= MAX_SIDE
  ) {
    return { buffer, mimeType: contentType, aspectRatio };
  }

  for (const side of [MAX_SIDE, ...FALLBACK_SIDES]) {
    for (const quality of QUALITIES) {
      const { data, info } = await sharp(buffer)
        .rotate()
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      if (data.length <= BLUESKY_IMAGE_MAX_BYTES) {
        return { buffer: data, mimeType: 'image/jpeg', aspectRatio: { width: info.width, height: info.height } };
      }
    }
  }
  return null;
}
