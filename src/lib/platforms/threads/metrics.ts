import type { SocialAccount } from '@/types/database';
import { unreadablePost, type CumulativeMetricField, type MetricsFetchResult } from '../common/metrics-fetch';
import { refreshThreadsToken, isThreadsTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published Threads post.
 * Uses Threads Graph API v1.0 — media fields + insights.
 */
export async function fetchThreadsMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  if (isThreadsTokenExpired(account) && account.accessToken) {
    try {
      await refreshThreadsToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`Threads token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  // Fetch all metrics via insights endpoint
  // (like_count etc. were removed as media fields)
  //
  // Null until the response names it. Initialising these to 0 meant a metric
  // Threads left out of `data` was stored as a measured zero.
  let likes: number | null = null;
  let comments: number | null = null;
  let reposts: number | null = null;
  let quotes: number | null = null;
  let impressions: number | null = null;

  // Try core metrics first, then additional ones separately
  const coreMetrics = 'views,likes,replies,reposts,quotes';
  const insightsUrl = `https://graph.threads.net/v1.0/${platformPostId}/insights?metric=${coreMetrics}&access_token=${account.accessToken}`;
  const insightsResponse = await fetch(insightsUrl);

  if (!insightsResponse.ok) {
    const errorText = await insightsResponse.text();
    throw new Error(`Threads API error (${insightsResponse.status}): ${errorText}`);
  }

  const insightsData = await insightsResponse.json() as {
    data?: Array<{ name: string; values: Array<{ value: number }> }>;
  };

  for (const metric of insightsData.data || []) {
    const value = metric.values?.[0]?.value;
    if (typeof value !== 'number') continue;
    switch (metric.name) {
      case 'views': impressions = value; break;
      case 'likes': likes = value; break;
      case 'replies': comments = value; break;
      case 'reposts': reposts = value; break;
      case 'quotes': quotes = value; break;
    }
  }

  if ([likes, comments, reposts, quotes, impressions].every((v) => v === null)) {
    return unreadablePost('empty_insights');
  }

  const unavailable: CumulativeMetricField[] = [];
  if (likes === null) unavailable.push('likes');
  if (comments === null) unavailable.push('comments');
  if (impressions === null) unavailable.push('impressions');
  // Shares is reposts + quotes; half a sum is not a reading.
  if (reposts === null || quotes === null) unavailable.push('shares');

  return {
    likes: likes ?? 0,
    comments: comments ?? 0,
    shares: (reposts ?? 0) + (quotes ?? 0),
    impressions: impressions ?? 0,
    ...(unavailable.length ? { unavailable, unavailableReason: 'partial_insights' } : {}),
    // The insights metric is literally named `views`. Declaring it keeps it out
    // of any sum with a true-impressions platform.
    basis: { impressions: 'views' },
  };
}
