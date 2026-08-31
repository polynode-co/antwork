import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Video lengths for a post's attachments, read from the media library.
 *
 * The publishers refuse an over-length video, but they do it from inside the
 * Cloud Task, after the post is written and the bytes are downloaded. The
 * composer now measures length in the browser at pick time and stores it on the
 * media doc, which makes the same question answerable at the moment someone
 * asks to publish — one indexed query, no download.
 *
 * The server has to ask it independently of the browser: the picker's check is
 * a courtesy to the person using the composer, and it is trivially bypassed by
 * a direct API call, an older client, or a draft assembled over MCP.
 *
 * Best-effort by design, and the failure direction matters. URLs with no
 * library doc — a file attached to a post without going through the library,
 * anything uploaded before duration capture existed — are simply absent from
 * the result, and an absent duration never blocks a publish. A Firestore
 * failure returns what was gathered rather than throwing, for the same reason:
 * refusing a valid video because a lookup failed is worse than the late
 * rejection this exists to prevent.
 */
export async function getMediaDurationsByUrl(
  workspaceId: string,
  urls: string[]
): Promise<Map<string, number>> {
  const found = new Map<string, number>();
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
        const duration = data?.durationSeconds;
        if (typeof url === 'string' && typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
          found.set(url, duration);
        }
      });
    } catch (error) {
      // error-reporting: log-only — a lookup that fails degrades to "duration
      // unknown", which is the same state as a file uploaded before capture
      // existed. Nothing is refused on its account.
      console.warn('[media-durations] lookup failed; skipping the length check for this batch:', error);
      return found;
    }
  }

  return found;
}
