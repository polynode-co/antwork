import type { SocialAccount } from '@/types/database';
import { MetricsUnavailableError, unreadablePost, type MetricsFetchResult } from '../common/metrics-fetch';
import { MastodonApiError, instanceUrlFor, mastodon, tokenFor } from './api';

interface StatusCounts {
  favourites_count?: number;
  reblogs_count?: number;
  replies_count?: number;
}

/**
 * A status's counters: `GET /api/v1/statuses/:id` on the account's server.
 *
 * Mastodon counts no views or impressions, for anyone; that is declared in
 * `metrics/capabilities.ts`, not reported as a failed read. The counts are the
 * home server's view: boosts and favourites from other servers arrive there by
 * federation, so a remote reply it never received is not counted.
 */
export async function fetchMastodonMetrics(account: SocialAccount, platformPostId: string): Promise<MetricsFetchResult> {
  let status: StatusCounts;
  try {
    status = await mastodon<StatusCounts>(instanceUrlFor(account), `/api/v1/statuses/${encodeURIComponent(platformPostId)}`, {
      token: tokenFor(account),
    });
  } catch (error) {
    // error-reporting: log-only — a deleted post is an answer, and any other
    // refusal becomes MetricsUnavailableError, which the registry handles
    if (error instanceof MastodonApiError) {
      if (error.status === 404) return unreadablePost('not_found');
      throw new MetricsUnavailableError('mastodon', error.status, error.message);
    }
    throw error;
  }

  return {
    likes: status.favourites_count ?? 0,
    comments: status.replies_count ?? 0,
    shares: status.reblogs_count ?? 0,
    impressions: 0,
  };
}
