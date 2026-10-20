/**
 * The scopes Google's consent screen asks for on a YouTube connect.
 *
 * `youtube.upload` and `youtube.readonly` are sensitive scopes.
 * `yt-analytics.readonly` (watch time, shares and subscribers gained per
 * video, https://developers.google.com/youtube/analytics/reference/reports/query)
 * is non-sensitive in the consent screen's Data Access list, so it needs no
 * verification and is asked of everyone.
 *
 * Channels connected before 2026-10-20 do not hold it until their next
 * reconnect (the connect route forces `prompt=consent`). Until then the
 * Analytics read answers 403, which the fetcher reads as "no scope" and keeps
 * the Data API numbers. Granular consent lets a user untick it too, with the
 * same result.
 */
export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
] as const;

/** The space-separated `scope` Google's authorize URL takes. */
export function youtubeConnectScope(): string {
  return YOUTUBE_SCOPES.join(' ');
}
