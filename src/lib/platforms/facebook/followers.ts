import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJson,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';

const FB_API_VERSION = 'v21.0';

/**
 * A Facebook Page's follower count: the Page field `followers_count`, read with
 * the stored Page access token (`pages_read_engagement`, which every connect
 * requests). Followers, not `fan_count` (likes): followers is what Meta's own
 * Page view leads with, and it counts people who follow without liking.
 * https://developers.facebook.com/docs/graph-api/reference/page/
 */
export async function fetchFacebookFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (!account.accessToken || !account.accountId) return unavailableFollowers('unreadable', 'token_expired');
  const res = await getJson(
    `https://graph.facebook.com/${FB_API_VERSION}/${account.accountId}?fields=followers_count&access_token=${account.accessToken}`,
  );
  if (!res.ok) return followersFromStatus(res.status);
  const count = asCount((res.data as { followers_count?: unknown }).followers_count);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
