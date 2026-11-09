/**
 * The files of a post read back from its platform (`fetchHistoricalPosts`), as
 * the platform's own read returns them, so `add_media(url=…)` can take one to
 * repost elsewhere ("get the reel's video to repost on Instagram").
 *
 * Only what the read already carries: no fetcher makes a call for it, and X
 * (billed per post read), LinkedIn (asset URNs), YouTube and TikTok (no file
 * in their APIs) give none. Platform CDN links expire within hours or days.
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
