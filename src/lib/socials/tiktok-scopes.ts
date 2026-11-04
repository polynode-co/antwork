/**
 * The scopes TikTok's consent screen asks for:
 *
 *   user.info.basic, video.publish, video.upload   connect and publish
 *   video.list       `POST /v2/video/query/` (like, comment, share, view counts)
 *                    https://developers.tiktok.com/doc/tiktok-api-v2-video-query
 *   user.info.stats  `GET /v2/user/info/?fields=follower_count`
 *                    https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info
 *
 * Accounts connected before the connect asked for them (outside
 * `scope-review.ts`) lack the two analytics scopes until they reconnect. Their reads answer 401
 * `scope_not_authorized`, which the fetchers report as `requires_scope`, not
 * as a failure.
 */
export const TIKTOK_BASE_SCOPES = ['user.info.basic', 'video.publish', 'video.upload'] as const;
export const TIKTOK_ANALYTICS_SCOPES = ['video.list', 'user.info.stats'] as const;

/** The comma-separated `scope` TikTok's authorize URL takes. */
export function tiktokConnectScope(): string {
  return [...TIKTOK_BASE_SCOPES, ...TIKTOK_ANALYTICS_SCOPES].join(',');
}
