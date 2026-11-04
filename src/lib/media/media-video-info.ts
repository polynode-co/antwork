import { getAdminStorage } from '@/lib/firebase-admin';
import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import { readStoredVideoTrackInfo } from '@/lib/platforms/common/storage-stream';
import type { VideoTrackInfo } from '@/lib/platforms/common/video-metadata';

/**
 * Picture size and frame rate of a post's videos, read from each file's
 * `moov` box in Firebase Storage (a few small range reads, never the video).
 *
 * Best-effort like `getMediaDurationsByUrl`: a URL outside our storage, a
 * missing file, a container we cannot parse or a failed read is simply absent
 * from the result, and absent never blocks a publish.
 */
/**
 * Answers kept per URL in this instance. A stored file's URL carries its own
 * token, so its bytes do not change under it; the composer re-checks the post
 * on screen after every edit, and this keeps that to one read per video.
 * Unknown answers are kept too (as null), for the same reason.
 */
const CACHE_MAX = 500;
const cache = new Map<string, VideoTrackInfo | null>();

function remember(url: string, info: VideoTrackInfo | null) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(url, info);
}

export async function getVideoTrackInfoByUrl(urls: string[]): Promise<Map<string, VideoTrackInfo>> {
  const found = new Map<string, VideoTrackInfo>();
  const unique = Array.from(new Set(urls.filter(Boolean)));
  await Promise.all(
    unique.map(async (url) => {
      if (cache.has(url)) {
        const known = cache.get(url);
        if (known) found.set(url, known);
        return;
      }
      try {
        const storageUrl = extractFirebaseStorageUrl(url);
        const match = storageUrl?.match(/\/o\/(.+?)(?:\?|$)/);
        if (!match?.[1]) return remember(url, null);
        const file = getAdminStorage().bucket().file(decodeURIComponent(match[1]));
        const [metadata] = await file.getMetadata();
        const size = Number(metadata.size ?? 0);
        if (!size) return remember(url, null);
        const info = await readStoredVideoTrackInfo(file, size);
        remember(url, info);
        if (info) found.set(url, info);
      } catch (error) {
        // error-reporting: log-only — an unreadable file is "unknown", which
        // never blocks; the platform still checks the video itself.
        console.warn('[video info] could not read a video header; skipping its picture check:', error instanceof Error ? error.message : error);
      }
    })
  );
  return found;
}
