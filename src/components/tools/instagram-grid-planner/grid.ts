/**
 * The planner's arithmetic: list order, posting order and split geometry.
 *
 * Kept free of the DOM so it can be tested. The list is always in GRID order:
 * index 0 is the top-left tile, which on Instagram is the newest post, so it is
 * the one published last. `postingOrder` turns that around for anything that
 * has to be done in time order (the prompt for the reader's AI, tile numbers).
 *
 * Tile shape. Instagram's profile grid moved from 1:1 squares to 3:4 portrait
 * tiles in January 2025, announced by Adam Mosseri:
 * https://www.kapwing.com/resources/instagrams-new-grid-layout-size-and-dimensions-2025/
 * (and the test that preceded it, https://www.engadget.com/social-media/instagrams-experimental-profile-grid-has-rectangular-images-instead-of-squares-160007086.html).
 * Buffer describes 4:5 previews for photos instead
 * (https://buffer.com/resources/instagram-grid/), and we found nothing on
 * Instagram's own help centre that settles it, so the planner defaults to 3:4
 * and offers 4:5 and the old 1:1 as toggles rather than asserting one.
 */

export type Aspect = '3:4' | '4:5' | '1:1';

export const ASPECTS: Aspect[] = ['3:4', '4:5', '1:1'];

export const DEFAULT_ASPECT: Aspect = '3:4';

/** Width over height. */
export const ASPECT_RATIO: Record<Aspect, number> = {
  '3:4': 3 / 4,
  '4:5': 4 / 5,
  '1:1': 1,
};

/** The profile grid is three columns on every screen size. */
export const GRID_COLUMNS = 3;

/** Widest tile the splitter writes. Instagram stores photos at up to 1,080
 *  pixels wide (https://help.instagram.com/1631821640426723), so anything
 *  wider is downscaled on upload anyway. */
export const MAX_TILE_WIDTH = 1080;

/** Move one item to a new index, returning a new array. Out-of-range targets
 *  clamp, so "move down" on the last item is a no-op rather than an error. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (target === from) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

export function removeAt<T>(list: readonly T[], index: number): T[] {
  return list.filter((_, i) => i !== index);
}

/** Grid order (newest first) to the order the posts go out (oldest first). */
export function postingOrder<T>(list: readonly T[]): T[] {
  return [...list].reverse();
}

/** 1-based place in the posting queue of the item at grid `index`. The
 *  top-left tile is posted last, so it gets the highest number. */
export function postNumber(index: number, total: number): number {
  return total - index;
}

export interface Rect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface SplitTile extends Rect {
  row: number;
  col: number;
  /** Grid index, 0 = top-left. */
  index: number;
  /** 1 = post this first. */
  post: number;
}

export interface SplitPlan {
  /** The centred area of the source image the tiles are cut from. */
  crop: Rect;
  tiles: SplitTile[];
  /** Pixel size each tile is written at. */
  outWidth: number;
  outHeight: number;
}

/**
 * Cut an image into `rows` x 3 tiles of the given tile shape.
 *
 * The source is centre-cropped to the shape of the whole block (three tiles
 * wide, `rows` tiles tall) so the tiles line up edge to edge on the profile.
 * Tiles are whole source pixels: the crop is trimmed to a multiple of the tile
 * size instead of letting the last tile absorb a remainder.
 */
export function planSplit(
  imageWidth: number,
  imageHeight: number,
  rows: number,
  aspect: Aspect,
): SplitPlan {
  const cols = GRID_COLUMNS;
  const tileRatio = ASPECT_RATIO[aspect];
  const blockRatio = (cols * tileRatio) / rows;

  // Largest block of that shape that fits inside the image.
  let blockW = imageWidth;
  let blockH = imageWidth / blockRatio;
  if (blockH > imageHeight) {
    blockH = imageHeight;
    blockW = imageHeight * blockRatio;
  }

  const tileW = Math.max(1, Math.floor(blockW / cols));
  const tileH = Math.max(1, Math.min(Math.floor(imageHeight / rows), Math.round(tileW / tileRatio)));
  const sw = tileW * cols;
  const sh = tileH * rows;
  const crop = {
    sx: Math.floor((imageWidth - sw) / 2),
    sy: Math.floor((imageHeight - sh) / 2),
    sw,
    sh,
  };

  const total = cols * rows;
  const tiles: SplitTile[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = row * cols + col;
      tiles.push({
        sx: crop.sx + col * tileW,
        sy: crop.sy + row * tileH,
        sw: tileW,
        sh: tileH,
        row,
        col,
        index,
        post: postNumber(index, total),
      });
    }
  }

  const scale = Math.min(1, MAX_TILE_WIDTH / tileW);
  return {
    crop,
    tiles,
    outWidth: Math.round(tileW * scale),
    outHeight: Math.round(tileH * scale),
  };
}

/** `photo.jpg` -> `photo-tile-03.png`, numbered by posting order so a sorted
 *  folder is already the order to post in. */
export function tileFileName(source: string, post: number): string {
  const base = source.replace(/\.[^./\\]+$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'image';
  return `${base}-tile-${String(post).padStart(2, '0')}.png`;
}
