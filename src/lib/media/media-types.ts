import { getAdminDb } from '@/lib/firebase-admin';
import { detectMediaTypeFromPath, type MediaType } from '@/lib/platforms/common/media-specs';

/**
 * What kind of file a post's media URL is: from its extension first, then from
 * what the media library recorded at upload.
 *
 * The extension is right for anything Antwork stored itself. It is wrong in the
 * one case that matters to a publish guard: a video at a URL with no usable
 * extension reads as "no video attached", and the guard refuses a TikTok post
 * that is perfectly valid. The library's `type` is the second opinion.
 *
 * Port of `detect_media_type` / `classify_media` (agent-service
 * `platform_rules.py`) and `get_media_types_by_url` (`firestore/posts.py`), so
 * the server-side readiness checks (`src/lib/posts/post-readiness.ts`) refuse
 * exactly what the MCP tools refuse today. `post-readiness-contract.test.ts`
 * holds the two to the same output.
 */

const RECORDED_TYPES: ReadonlySet<string> = new Set(['image', 'video', 'document', 'gif']);

/**
 * Decode `%XX` runs the way Python's `unquote` does: a malformed escape stays
 * verbatim instead of throwing, and the extension test still runs on the rest.
 */
export function unquote(path: string): string {
  return path.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      // error-reporting: log-only — bytes that are not UTF-8 keep their
      // escaped form; only the extension at the end of the path is read.
      return run;
    }
  });
}

/**
 * The part of a media URL an extension can be read off. Firebase Storage
 * download URLs carry the object path percent-encoded after `/o/`, so the raw
 * URL shows none.
 */
function detectionPath(url: string): string {
  if (!url) return '';
  const idx = url.indexOf('/o/');
  const rest = idx === -1 ? url : url.slice(idx + 3);
  return unquote(rest.split('?', 1)[0]);
}

/** image / video / gif / document from the URL alone, or null when it says nothing. */
export function detectMediaTypeFromUrl(url: string): MediaType | null {
  const path = detectionPath(url);
  if (!path) return null;
  return detectMediaTypeFromPath(path);
}

/** The URL's media type, preferring its extension, falling back to the library record. */
export function classifyMedia(
  url: string,
  knownTypes?: ReadonlyMap<string, string> | null
): MediaType | null {
  const detected = detectMediaTypeFromUrl(url);
  if (detected) return detected;
  const recorded = knownTypes?.get(url);
  return recorded && RECORDED_TYPES.has(recorded) ? (recorded as MediaType) : null;
}

/**
 * The media type the workspace's library recorded for each URL, lowercased.
 *
 * Best-effort, like `getMediaDurationsByUrl`: URLs with no library doc are
 * absent, and a failed read returns what was gathered. The caller still has the
 * extension, so a lookup failure degrades the check rather than refusing a post.
 */
export async function getMediaTypesByUrl(
  workspaceId: string,
  urls: string[]
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!workspaceId || urls.length === 0) return found;

  const unique = Array.from(new Set(urls.filter(Boolean)));
  const db = getAdminDb();

  // Firestore `in` takes at most 30 values per query.
  for (let start = 0; start < unique.length; start += 30) {
    const chunk = unique.slice(start, start + 30);
    try {
      const snap = await db
        .collection('media')
        .where('workspaceId', '==', workspaceId)
        .where('url', 'in', chunk)
        .get();
      snap.docs.forEach((doc) => {
        const data = doc.data();
        const url = data?.url;
        const type = data?.type;
        if (typeof url === 'string' && url && type) found.set(url, String(type).toLowerCase());
      });
    } catch (error) {
      // error-reporting: log-only — the extension is still read; a failed
      // lookup only loses the fallback for extension-less URLs.
      console.warn('[media-types] lookup failed; classifying this batch by extension only:', error);
      return found;
    }
  }

  return found;
}
