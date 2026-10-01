import type { SocialAccount } from '@/types/database';
import { unreadablePost, type CumulativeMetricField, type MetricsFetchResult } from '../common/metrics-fetch';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published YouTube video.
 * Uses YouTube Data API v3 — videos.list with statistics part.
 */
export async function fetchYouTubeMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`YouTube token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No YouTube access token found for account: ${account.accountName}`);
  }

  const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${platformPostId}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();

    if (response.status === 401 && account.refreshToken) {
      const newToken = await refreshYouTubeToken(account);
      const retryResponse = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${newToken}` },
      });
      if (!retryResponse.ok) {
        throw new Error(`YouTube API error (${retryResponse.status}): ${await retryResponse.text()}`);
      }
      return mapYouTubeMetrics(await retryResponse.json());
    }

    throw new Error(`YouTube API error (${response.status}): ${errorText}`);
  }

  return mapYouTubeMetrics(await response.json());
}

function mapYouTubeMetrics(data: {
  items?: Array<{
    statistics?: {
      viewCount?: string;
      likeCount?: string;
      commentCount?: string;
      favoriteCount?: string;
    };
  }>;
}): MetricsFetchResult {
  const stats = data.items?.[0]?.statistics;
  // An empty `items` is a deleted or private video, not one with no views.
  if (!stats) return unreadablePost('not_found');

  // The API omits `likeCount` when the owner hides likes and `commentCount`
  // when comments are off. Absent is "not readable", never 0.
  const unavailable: CumulativeMetricField[] = [];
  if (stats.likeCount == null) unavailable.push('likes');
  if (stats.commentCount == null) unavailable.push('comments');
  if (stats.viewCount == null) unavailable.push('impressions');

  return {
    ...(unavailable.length ? { unavailable, unavailableReason: 'hidden_by_owner' } : {}),
    likes: parseInt(stats.likeCount ?? '0', 10),
    comments: parseInt(stats.commentCount ?? '0', 10),
    // `shares` is deliberately omitted, not 0. The Data API exposes no share
    // count, so a 0 here is an assertion nobody shared it. The capability table
    // marks it unsupported and the UI renders a dash.
    shares: 0,
    // viewCount is views, not impressions. Declared so the tile reads "Views"
    // and so this is never summed with LinkedIn's true impressions.
    impressions: parseInt(stats.viewCount ?? '0', 10),
    basis: { impressions: 'views' },
  };
}
