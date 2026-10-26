import type { SocialAccount } from '@/types/database';
import {
  asCount,
  FOLLOWER_FETCH_TIMEOUT_MS,
  followersFromStatus,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isTokenExpired } from '../common/token-utils';
import { parseTikTokBody, TIKTOK_SCOPE_NOT_AUTHORIZED, tiktokErrorCode } from './api-error';
import { refreshTikTokToken } from './token';

const USER_INFO_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=follower_count';

/**
 * A TikTok account's follower count: `GET /v2/user/info/?fields=follower_count`,
 * which needs `user.info.stats`.
 * https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info
 *
 * The scope is gated: only the accounts in
 * `src/lib/socials/tiktok-scopes.ts` are asked for it; `staticFollowerReading`
 * answers for every other account without a request. A token that lacks it
 * anyway answers 401 `scope_not_authorized`: requires_scope, not an error.
 */
export async function fetchTikTokFollowers(account: SocialAccount): Promise<FollowerReading> {
  // TikTok access tokens live 24 hours.
  if (isTokenExpired(account, 60) && account.refreshToken) {
    try {
      await refreshTikTokToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] TikTok token refresh failed:', error);
    }
  }
  if (!account.accessToken) return unavailableFollowers('unreadable', 'token_expired');

  let res = await get(account.accessToken);
  if (res.code === TIKTOK_SCOPE_NOT_AUTHORIZED) return unavailableFollowers('unsupported', 'requires_scope');
  if (res.status === 401 && account.refreshToken) {
    let fresh: string;
    try {
      fresh = await refreshTikTokToken(account);
    } catch (error) {
      // error-reporting: log-only — the token is dead; the snapshot records
      // `token_expired` and the connection-health cron owns reconnect prompts
      console.warn('[followers] TikTok token refresh after 401 failed:', error);
      return unavailableFollowers('unreadable', 'token_expired');
    }
    res = await get(fresh);
    if (res.code === TIKTOK_SCOPE_NOT_AUTHORIZED) return unavailableFollowers('unsupported', 'requires_scope');
  }
  if (res.status !== 200) return followersFromStatus(res.status);
  // TikTok also reports failures in the body of a 200.
  if (res.code) return unavailableFollowers('unreadable', 'platform_error');

  const count = asCount((res.body as { data?: { user?: { follower_count?: unknown } } } | null)?.data?.user?.follower_count);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}

async function get(token: string): Promise<{ status: number; body: unknown; code: string | null }> {
  const response = await fetch(USER_INFO_URL, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(FOLLOWER_FETCH_TIMEOUT_MS),
  });
  const body = parseTikTokBody(await response.text());
  return { status: response.status, body, code: tiktokErrorCode(body) };
}
