/**
 * The switch for the "Ready for YouTube" page and everything behind it: the
 * page, its menu entry, its emails and its upload path. Off in production
 * until the whole flow works, on everywhere else. `YOUTUBE_PAGE_ENABLED`
 * (`true` / `false`) on the service overrides it either way.
 *
 * Server only: the browser reads the answer from its access flags
 * (`AccessFlags.youtubePage`).
 */
export function youtubePageEnabled(): boolean {
  const flag = process.env.YOUTUBE_PAGE_ENABLED;
  if (flag === 'true' || flag === 'false') return flag === 'true';
  return process.env.NEXT_PUBLIC_ENV !== 'prd';
}
