import { inScopeReview } from './scope-review';

/**
 * The scopes Google's consent screen asks for on a YouTube connect.
 *
 * Connect and publish need `youtube.upload` and `youtube.readonly`. Watch time, shares
 * and subscribers gained per video come from the YouTube Analytics API, which
 * needs `yt-analytics.readonly`, a sensitive scope
 * for this OAuth client.
 * https://developers.google.com/youtube/analytics/reference/reports/query
 *
 * A sensitive scope can stop users outside the consent screen's
 * test users at a warning, so it is requested only for the
 * accounts in `scope-review.ts`.
 *
 * To ask everyone, set `YOUTUBE_ANALYTICS_APPROVED` to true (or
 * delete it and the `inScopeReview` check) so everyone is asked. Channels
 * connected before that pick it up on their next reconnect (the connect route
 * forces `prompt=consent`); until then they read exactly what they read today.
 */
const YOUTUBE_ANALYTICS_APPROVED = false;

export const YOUTUBE_BASE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
] as const;
export const YOUTUBE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';

/**
 * Whether this user is asked for `yt-analytics.readonly`. A channel whose owner
 * is not cannot hold it, so the metrics refresh never calls the Analytics API
 * for it. Asked does not mean granted (Google's granular consent lets a user
 * untick it); the fetcher reads a 403 as "no scope" and keeps the Data API
 * numbers.
 */
export function youtubeAnalyticsRequestedFor(userId: string | null | undefined): boolean {
  return YOUTUBE_ANALYTICS_APPROVED || inScopeReview(userId);
}

/** The space-separated `scope` Google's authorize URL takes. */
export function youtubeConnectScope(userId: string): string {
  return [
    ...YOUTUBE_BASE_SCOPES,
    ...(youtubeAnalyticsRequestedFor(userId) ? [YOUTUBE_ANALYTICS_SCOPE] : []),
  ].join(' ');
}
