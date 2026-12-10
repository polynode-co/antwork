/**
 * The files of a post read back from its platform (`fetchHistoricalPosts`), as
 * the platform's own read returns them, so `add_media(url=…)` can take one to
 * repost elsewhere.
 *
 * Only what the read already carries: no fetcher makes a call for it, and X
 * (billed per post read), LinkedIn (asset URNs), YouTube and TikTok (no file
 * in their APIs) give none. Platform CDN links expire within hours or days.
 *
 * Each read also keeps the post's preview image and a video's length where
 * the same call carries them (`previewImageUrl`, `durationSeconds`), which
 * `fetchPlatformPosts` hands out as a signed `previewUrl` (`media/preview-url.ts`).
 */

/** At most this many per post: a carousel's slides. */
const MAX_MEDIA = 10;

/** The https URLs among `candidates`, deduplicated, in order; undefined when none. */
export function mediaUrlsOf(candidates: unknown[]): string[] | undefined {
  const urls: string[] = [];
  for (const c of candidates) {
    if (typeof c !== 'string' || !c.startsWith('https://') || urls.includes(c)) continue;
    urls.push(c);
    if (urls.length >= MAX_MEDIA) break;
  }
  return urls.length ? urls : undefined;
}

/** The first https URL among `candidates`: a post's preview image (`PlatformPost.previewImageUrl`). */
export function firstHttpsUrl(candidates: unknown[]): string | undefined {
  return candidates.find((c): c is string => typeof c === 'string' && c.startsWith('https://'));
}

/** `{previewImageUrl}` when there is one, else nothing: spread into a post. */
export function previewOf(previewImageUrl: string | undefined): { previewImageUrl?: string } {
  return previewImageUrl ? { previewImageUrl } : {};
}

type GraphMedia ={ media_type?: string; media_url?: string; thumbnail_url?: string };

/**
 * The preview image of an Instagram or Threads media item read with
 * `thumbnail_url` and `children{media_url,thumbnail_url,media_type}`: a
 * video's thumbnail, else the image itself; a carousel's first slide. A
 * video's `media_url` is the video file, never a preview. Neither API gives a
 * video's length.
 */
export function graphMediaPreview(item: GraphMedia & { children?: { data?: GraphMedia[] } }): { previewImageUrl?: string } {
  const first = item.children?.data?.[0];
  const imageOf = (m: GraphMedia | undefined) => (m && m.media_type !== 'VIDEO' ? m.media_url : undefined);
  return previewOf(firstHttpsUrl(first ? [first.thumbnail_url, imageOf(first)] : [item.thumbnail_url, imageOf(item)]));
}

/** A video length a network reported, as whole seconds; undefined when it is not a positive number. */
export function wholeSeconds(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n)) : undefined;
}

/** An ISO 8601 duration (YouTube's `contentDetails.duration`, `PT1H2M3S`) in seconds; undefined otherwise. */
export function isoDurationSeconds(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const m = value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m || value === 'P' || value.endsWith('T')) return undefined;
  const [, d, h, min, s] = m;
  return wholeSeconds(Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0));
}
