import sharp from 'sharp';
import { getAdminStorage } from '@/lib/firebase-admin';
import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import type { MediaFacts } from '@/lib/platforms/common/media-file-rules';
import { readStoredVideoFacts } from '@/lib/platforms/common/storage-stream';

/**
 * What the platform rules need to know about a post's files, read from
 * Firebase Storage without downloading them: the size from the object's
 * metadata, a video's picture size and frame rate from its `moov` box, an
 * image's pixel size from its first bytes.
 *
 * Best-effort like `getMediaDurationsByUrl`: a URL outside our storage, a
 * missing file, a format we cannot parse or a failed read leaves that fact
 * null (or the URL absent), and nothing unknown blocks a publish.
 */

/** Enough for the header of any JPEG, PNG or WebP, EXIF thumbnail included. */
const IMAGE_HEAD_BYTES = 256 * 1024;

/**
 * Answers kept per URL in this instance. A stored file's URL carries its own
 * token, so its bytes do not change under it; the composer re-checks the post
 * on screen after every edit, and this keeps that to one read per file.
 */
const CACHE_MAX = 500;
const cache = new Map<string, { facts: MediaFacts | null; imageSizeRead: boolean }>();

function remember(url: string, facts: MediaFacts | null, imageSizeRead: boolean) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(url, { facts, imageSizeRead });
}

async function readImageSize(file: { download(o: { start: number; end: number }): Promise<[Buffer]> }, size: number) {
  const [head] = await file.download({ start: 0, end: Math.min(size, IMAGE_HEAD_BYTES) - 1 });
  const meta = await sharp(head).metadata();
  if (!meta.width || !meta.height) return null;
  // EXIF orientations 5-8 are rotated a quarter turn: the photo displays the other way round.
  const turned = (meta.orientation ?? 1) >= 5;
  return turned ? { width: meta.height, height: meta.width } : { width: meta.width, height: meta.height };
}

async function readFacts(url: string, imageSize: boolean): Promise<MediaFacts | null> {
  const match = extractFirebaseStorageUrl(url)?.match(/\/o\/(.+?)(?:\?|$)/);
  if (!match?.[1]) return null;
  const file = getAdminStorage().bucket().file(decodeURIComponent(match[1]));
  const [metadata] = await file.getMetadata();
  const sizeBytes = Number(metadata.size ?? 0) || null;
  const facts: MediaFacts = { sizeBytes, width: null, height: null, fps: null, durationSeconds: null };
  const contentType = String(metadata.contentType ?? '');
  if (!sizeBytes) return facts;
  if (contentType.startsWith('video/')) {
    const { track, truncated } = await readStoredVideoFacts(file, sizeBytes);
    if (track) Object.assign(facts, track);
    if (truncated) facts.truncated = true;
  } else if (imageSize && contentType.startsWith('image/') && contentType !== 'image/gif') {
    try {
      Object.assign(facts, (await readImageSize(file, sizeBytes)) ?? {});
    } catch (error) {
      // error-reporting: log-only — an unreadable header leaves the size unknown, which never blocks.
      console.warn('[media facts] could not read an image header:', error instanceof Error ? error.message : error);
    }
  }
  return facts;
}

export async function getMediaFactsByUrl(
  urls: string[],
  options: { imageSize?: boolean } = {}
): Promise<Map<string, MediaFacts>> {
  const imageSize = options.imageSize === true;
  const found = new Map<string, MediaFacts>();
  await Promise.all(
    Array.from(new Set(urls.filter(Boolean))).map(async (url) => {
      const hit = cache.get(url);
      if (hit && (hit.imageSizeRead || !imageSize)) {
        if (hit.facts) found.set(url, hit.facts);
        return;
      }
      try {
        const facts = await readFacts(url, imageSize);
        remember(url, facts, imageSize);
        if (facts) found.set(url, facts);
      } catch (error) {
        // error-reporting: log-only — an unreadable file is "unknown", which
        // never blocks; the platform still checks the file itself.
        console.warn('[media facts] could not read a file; skipping its checks:', error instanceof Error ? error.message : error);
      }
    })
  );
  return found;
}
