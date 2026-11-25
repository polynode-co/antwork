import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJsonWithRefresh,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { recordXSubscription, subscriptionTypeFrom } from './subscription';
import { isXTokenExpired, refreshXToken } from './token';

/**
 * The authenticated X user's follower count:
 *
 *   GET /2/users/me?user.fields=public_metrics,subscription_type → data.public_metrics.followers_count
 *
 * The same read carries the account's X subscription, stored when it changed
 * (`subscription.ts`): it decides whether a post may run past 280 characters.
 *
 * Needs `users.read` (+ `tweet.read`), both already requested at connect.
 * https://docs.x.com/x-api/fundamentals/data-dictionary
 *
 * COST: X bills this pay-per-use, about $0.010 per user read. The snapshot cron
 * calls it at most once per account per day (~$0.30 per X account per month);
 * nothing else should, and no page or MCP read may trigger it.
 */
export async function fetchXFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isXTokenExpired(account) && account.refreshToken) {
    try {
      await refreshXToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] X token refresh failed:', error);
    }
  }
  if (!account.accessToken) return unavailableFollowers('unreadable', 'token_expired');

  const res = await getJsonWithRefresh(
    'https://api.x.com/2/users/me?user.fields=public_metrics,subscription_type',
    account.accessToken,
    account.refreshToken ? () => refreshXToken(account) : null,
  );
  if (!res.ok) return followersFromStatus(res.status);
  const body = res.data as { data?: { public_metrics?: { followers_count?: unknown }; subscription_type?: unknown } };
  if (!body.data) return unavailableFollowers('unreadable', 'not_found');
  await recordXSubscription(account.id, subscriptionTypeFrom(body.data), account.xSubscriptionType, account.xLongPostRefusedAt);
  const count = asCount(body.data.public_metrics?.followers_count);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
