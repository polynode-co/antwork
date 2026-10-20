import type { SocialAccount } from '@/types/database';
import {
  asCount,
  followersFromStatus,
  getJsonWithRefresh,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isYouTubeTokenExpired, refreshYouTubeToken } from './token';

/**
 * A YouTube channel's subscriber count: `channels.list` with
 * `part=statistics` → `statistics.subscriberCount` (`youtube.readonly`).
 *
 * The API rounds it to three significant figures, so it is stored as
 * `approximate`. A channel can hide it (`hiddenSubscriberCount: true`), which
 * is the owner's choice and reads as unsupported rather than as 0.
 * https://developers.google.com/youtube/v3/docs/channels
 *
 * By channel id when we stored one (`UC…`), so a token with several brand
 * channels answers for the connected one; `mine=true` otherwise.
 */
export async function fetchYouTubeFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] YouTube token refresh failed:', error);
    }
  }
  if (!account.accessToken) return unavailableFollowers('unreadable', 'token_expired');

  const selector = account.accountId?.startsWith('UC')
    ? `id=${encodeURIComponent(account.accountId)}`
    : 'mine=true';
  const res = await getJsonWithRefresh(
    `https://www.googleapis.com/youtube/v3/channels?part=statistics&${selector}`,
    account.accessToken,
    account.refreshToken ? () => refreshYouTubeToken(account) : null,
  );
  if (!res.ok) return followersFromStatus(res.status);
  const stats = (res.data as {
    items?: Array<{ statistics?: { subscriberCount?: unknown; hiddenSubscriberCount?: boolean } }>;
  }).items?.[0]?.statistics;
  if (!stats) return unavailableFollowers('unreadable', 'not_found');
  if (stats.hiddenSubscriberCount) return unavailableFollowers('unsupported', 'hidden_by_owner');
  const count = asCount(stats.subscriberCount);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count, true);
}
