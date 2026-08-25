import type { SocialAccount } from '@/types/database';
import type { CumulativeMetricField, MetricsFetchResult } from '../common/metrics-fetch';
import { refreshInstagramToken } from './token';
import { isInstagramTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published Instagram post.
 * Uses Instagram Graph API - media fields + insights endpoint.
 */
export async function fetchInstagramMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Refresh token if needed
  if (isInstagramTokenExpired(account) && account.accessToken) {
    try {
      await refreshInstagramToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`Instagram token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  // Determine which API host to use based on login type
  const apiHost = account.loginType === 'instagram_business_login'
    ? 'https://graph.instagram.com'
    : 'https://graph.facebook.com';

  // Fetch basic media fields (like_count, comments_count)
  const mediaFieldsUrl = `${apiHost}/v18.0/${platformPostId}?fields=like_count,comments_count&access_token=${account.accessToken}`;
  const mediaResponse = await fetch(mediaFieldsUrl);

  if (!mediaResponse.ok) {
    const errorText = await mediaResponse.text();
    throw new Error(`Instagram API error (${mediaResponse.status}): ${errorText}`);
  }

  const mediaData = await mediaResponse.json() as {
    like_count?: number;
    comments_count?: number;
  };

  // Fetch insights for impressions, reach, saved, shares.
  //
  // These four come from a separate endpoint that legitimately refuses for some
  // post types (stories) and transiently fails for the rest. Either way a
  // failure means "we don't know", not "zero" — reporting 0 here walks the
  // lifetime counters backwards and makes the daily rollup re-count the post.
  let impressions = 0;
  let reach = 0;
  let saves = 0;
  let shares = 0;
  let insightsRead = false;

  try {
    const insightsUrl = `${apiHost}/v18.0/${platformPostId}/insights?metric=impressions,reach,saved,shares&access_token=${account.accessToken}`;
    const insightsResponse = await fetch(insightsUrl);

    if (insightsResponse.ok) {
      const insightsData = await insightsResponse.json() as {
        data?: Array<{
          name: string;
          values: Array<{ value: number }>;
        }>;
      };

      for (const metric of insightsData.data || []) {
        const value = metric.values?.[0]?.value ?? 0;
        switch (metric.name) {
          case 'impressions': impressions = value; break;
          case 'reach': reach = value; break;
          case 'saved': saves = value; break;
          case 'shares': shares = value; break;
        }
      }
      insightsRead = true;
    } else {
      console.warn(
        `Instagram insights returned ${insightsResponse.status} for post ${platformPostId}`,
      );
    }
  } catch (error) {
    // error-reporting: log-only — insights are unavailable for several post types
    // by design
    // Insights may not be available for all post types (e.g., stories)
    console.warn(`Instagram insights not available for post ${platformPostId}:`, error);
  }

  const unavailable: CumulativeMetricField[] = insightsRead
    ? []
    : ['impressions', 'reach', 'saves', 'shares'];

  return {
    likes: mediaData.like_count ?? 0,
    comments: mediaData.comments_count ?? 0,
    shares,
    impressions,
    saves,
    reach,
    ...(unavailable.length ? { unavailable } : {}),
  };
}
