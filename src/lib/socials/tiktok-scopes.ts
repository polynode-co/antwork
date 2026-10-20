import { inScopeReview } from './scope-review';

/**
 * The scopes TikTok's consent screen asks for.
 *
 * Connect and publish need `user.info.basic`, `video.publish` and
 * `video.upload`. Analytics needs two more:
 *
 *   video.list       `POST /v2/video/query/` (like, comment, share, view counts)
 *                    https://developers.tiktok.com/doc/tiktok-api-v2-video-query
 *   user.info.stats  `GET /v2/user/info/?fields=follower_count`
 *                    https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info
 *
 * Asking anyone outside the app's sandbox for an unapproved scope breaks the
 * consent screen, so they are requested only for the accounts in
 * `scope-review.ts`, exactly as Facebook's `read_insights` is.
 *
 * To ask everyone, set `TIKTOK_ANALYTICS_APPROVED` to true (or
 * delete it and the `inScopeReview` check) so everyone is asked. Accounts
 * connected before that pick the scopes up on their next reconnect; until
 * then the metrics refresh skips their posts and the read model shows
 * `requires_elevated_scope` rather than a failed read.
 */
const TIKTOK_ANALYTICS_APPROVED = false;

export const TIKTOK_BASE_SCOPES = ['user.info.basic', 'video.publish', 'video.upload'] as const;
export const TIKTOK_ANALYTICS_SCOPES = ['video.list', 'user.info.stats'] as const;

/**
 * Whether this user is asked for the analytics scopes at connect. A TikTok
 * account whose owner is not cannot hold them, so nothing asks TikTok for its
 * stats. Asked does not mean granted; the fetchers still handle
 * `scope_not_authorized` for an account connected before the user was.
 */
export function tiktokAnalyticsRequestedFor(userId: string | null | undefined): boolean {
  return TIKTOK_ANALYTICS_APPROVED || inScopeReview(userId);
}

/** The comma-separated `scope` TikTok's authorize URL takes. */
export function tiktokConnectScope(userId: string): string {
  return [
    ...TIKTOK_BASE_SCOPES,
    ...(tiktokAnalyticsRequestedFor(userId) ? TIKTOK_ANALYTICS_SCOPES : []),
  ].join(',');
}
