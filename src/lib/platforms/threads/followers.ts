import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJson,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isThreadsTokenExpired, refreshThreadsToken } from './token';

/**
 * A Threads profile's follower count: user insights metric `followers_count`.
 *
 *   GET /me/threads_insights?metric=followers_count
 *   → { data: [{ name: 'followers_count', total_value: { value: N } }] }
 *
 * A "Total Value" metric (no `values` series, and `since`/`until` are not
 * supported for it), behind `threads_manage_insights`. Without that permission,
 * a 400/403 here is not a fault, and reads as
 * `awaiting_permission` — the same buckets the refresh cron treats as
 * permission-pending.
 * https://developers.facebook.com/docs/threads/insights
 */
export async function fetchThreadsFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isThreadsTokenExpired(account) && account.accessToken) {
    try {
      await refreshThreadsToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] Threads token refresh failed:', error);
    }
  }
  if (!account.accessToken) return unavailableFollowers('unreadable', 'token_expired');

  const res = await getJson(
    `https://graph.threads.net/v1.0/me/threads_insights?metric=followers_count&access_token=${account.accessToken}`,
  );
  if (!res.ok) {
    if (res.status === 400 || res.status === 403) return unavailableFollowers('awaiting_permission', 'awaiting_review');
    return followersFromStatus(res.status);
  }
  const data = (res.data as { data?: Array<{ name?: string; total_value?: { value?: unknown } }> }).data ?? [];
  const metric = data.find((m) => m.name === 'followers_count') ?? data[0];
  const count = asCount(metric?.total_value?.value);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
