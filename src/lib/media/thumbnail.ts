/**
 * Small versions of library images, for grid cards (#3403).
 *
 * Cards used to draw every image from its full-size original: one phone on the
 * media page pulled 111 MB for 40 images in a minute, most of them 3 MB PNGs.
 * A card now asks `/api/image/proxy` for `w=<width>`, and the proxy answers
 * with a WebP whose short edge is that width (sharp, in the route). The preview
 * still loads the original.
 *
 * Pure and client-safe: the card builds the URL and the route sizes the image
 * from the same numbers.
 */

/**
 * The only widths the proxy makes. Any other `w` snaps up to one of these, so a
 * caller cannot fill the cache with one entry per pixel. 640 covers a card on a
 * 3x phone (a third of the screen, about 130 CSS px) and on a 2x desktop
 * (200 px); 128 covers the 22 px list-view tile.
 */
export const THUMBNAIL_WIDTHS = [128, 384, 640] as const

export type ThumbnailWidth = (typeof THUMBNAIL_WIDTHS)[number]

/** The long edge is at most this many times the width, so a panorama stays small too. */
const MAX_ASPECT = 4

/** `width` rounded up to a width the proxy makes, the largest one past the end. */
export function snapThumbnailWidth(width: number): ThumbnailWidth {
  for (const w of THUMBNAIL_WIDTHS) {
    if (width <= w) return w
  }
  return THUMBNAIL_WIDTHS[THUMBNAIL_WIDTHS.length - 1]
}

/** `w` from a query string, snapped; null when absent or not a positive number. */
export function parseThumbnailWidth(raw: string | null): ThumbnailWidth | null {
  if (!raw) return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return snapThumbnailWidth(n)
}

/**
 * The pixel size of the thumbnail of a `width` x `height` image: the short edge
 * at `w` (so it still fills a square card under `object-cover`), the long edge
 * at most `MAX_ASPECT * w`, and never larger than the source.
 */
export function thumbnailSize(width: number, height: number, w: number): { width: number; height: number } {
  const scale = Math.min(1, w / Math.min(width, height), (MAX_ASPECT * w) / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Whether an image served as a `w` thumbnail is the source at its own size, so
 * its natural size is the file's. A downscaled one has its short edge at `w` or
 * its long edge at `MAX_ASPECT * w`; anything under both was not touched.
 */
export function isUnscaledThumbnail(naturalWidth: number, naturalHeight: number, w: number): boolean {
  return Math.min(naturalWidth, naturalHeight) < w && Math.max(naturalWidth, naturalHeight) < MAX_ASPECT * w
}

/**
 * The thumbnail URL for a display URL from `mediaDisplayUrl`, or null when it is
 * not one the proxy serves (an external URL, an empty one).
 */
export function thumbnailUrl(displayUrl: string, width: number): string | null {
  if (!displayUrl) return null
  const path = displayUrl.split('?')[0]
  if (!path.endsWith('/api/image/proxy')) return null
  const w = snapThumbnailWidth(width)
  return `${displayUrl}${displayUrl.includes('?') ? '&' : '?'}w=${w}`
}

/** The `w` a thumbnail URL asked for, or null when it is not a thumbnail URL. */
export function thumbnailWidthOf(url: string): ThumbnailWidth | null {
  const query = url.split('?')[1]
  if (!query) return null
  return parseThumbnailWidth(new URLSearchParams(query).get('w'))
}
