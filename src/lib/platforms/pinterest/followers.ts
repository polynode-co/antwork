import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJsonWithRefresh,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isTokenExpired } from '../common/token-utils';
import { getPinterestApiBaseUrl, refreshPinterestToken } from './token';

/**
 * A Pinterest account's follower count: `GET /v5/user_account` →
 * `follower_count` (`user_accounts:read`, requested at connect).
 * https://developers.pinterest.com/docs/api/v5/user_account-get
 */
export async function fetchPinterestFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshPinterestToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] Pinterest token refresh failed:', error);
    }
  }
  if (!account.accessToken) return unavailableFollowers('unreadable', 'token_expired');

  const res = await getJsonWithRefresh(
    `${getPinterestApiBaseUrl()}/v5/user_account`,
    account.accessToken,
    account.refreshToken ? () => refreshPinterestToken(account) : null,
  );
  if (!res.ok) return followersFromStatus(res.status);
  const count = asCount((res.data as { follower_count?: unknown }).follower_count);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
