import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJson,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isInstagramTokenExpired, refreshInstagramToken } from './token';

const IG_API_VERSION = 'v23.0';

/**
 * An Instagram professional account's follower count: the IG User field
 * `followers_count`.
 *
 * A basic profile field, not an insight, so it needs only
 * `instagram_business_basic` (Business Login) or `instagram_basic` (Facebook
 * Login) and keeps working without the insights permission.
 * https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user
 */
export async function fetchInstagramFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isInstagramTokenExpired(account) && account.accessToken) {
    try {
      await refreshInstagramToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] Instagram token refresh failed:', error);
    }
  }
  if (!account.accessToken || !account.accountId) return unavailableFollowers('unreadable', 'token_expired');

  const host = account.loginType === 'instagram_business_login' ? 'https://graph.instagram.com' : 'https://graph.facebook.com';
  const res = await getJson(
    `${host}/${IG_API_VERSION}/${account.accountId}?fields=followers_count&access_token=${account.accessToken}`,
  );
  if (!res.ok) return followersFromStatus(res.status);
  const count = asCount((res.data as { followers_count?: unknown }).followers_count);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
