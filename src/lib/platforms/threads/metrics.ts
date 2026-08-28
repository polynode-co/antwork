import type { SocialAccount } from '@/types/database';
import type { MetricsFetchResult } from '../common/metrics-fetch';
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
  let likes = 0;
  let comments = 0;
  let reposts = 0;
  let quotes = 0;
  let impressions = 0;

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
    const value = metric.values?.[0]?.value ?? 0;
    switch (metric.name) {
      case 'views': impressions = value; break;
      case 'likes': likes = value; break;
      case 'replies': comments = value; break;
      case 'reposts': reposts = value; break;
      case 'quotes': quotes = value; break;
    }
  }

  return {
    likes,
    comments,
    shares: reposts + quotes,
    impressions,
    // The insights metric is literally named `views`. Declaring it keeps it out
    // of any sum with a true-impressions platform.
    basis: { impressions: 'views' },
  };
}
