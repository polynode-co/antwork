import type { SocialAccount } from '@/types/database';
import { MetricsUnavailableError, unreadablePost, type MetricsFetchResult } from '../common/metrics-fetch';
import { refreshTikTokToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published TikTok video.
 * Uses TikTok Content Posting API v2 — video query endpoint.
 */
export async function fetchTikTokMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // TikTok tokens expire in 24 hours, refresh if within 1 hour
  if (isTokenExpired(account, 60) && account.refreshToken) {
    try {
      await refreshTikTokToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`TikTok token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No TikTok access token found for account: ${account.accountName}`);
  }

  // Use the Video Query API to get metrics
  const url = 'https://open.tiktokapis.com/v2/video/query/';

  const response = await fetch(`${url}?fields=like_count,comment_count,share_count,view_count`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filters: {
        video_ids: [platformPostId],
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();

    if (response.status === 401 && account.refreshToken) {
      const newToken = await refreshTikTokToken(account);
      const retryResponse = await fetch(`${url}?fields=like_count,comment_count,share_count,view_count`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${newToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          filters: { video_ids: [platformPostId] },
        }),
      });
      if (!retryResponse.ok) {
        throw new Error(`TikTok API error (${retryResponse.status}): ${await retryResponse.text()}`);
      }
      return mapTikTokMetrics(await retryResponse.json());
    }

    throw new Error(`TikTok API error (${response.status}): ${errorText}`);
  }

  return mapTikTokMetrics(await response.json());
}

function mapTikTokMetrics(data: {
  error?: { code?: string; message?: string };
  data?: {
    videos?: Array<{
      like_count?: number;
      comment_count?: number;
      share_count?: number;
      view_count?: number;
    }>;
  };
}): MetricsFetchResult {
  // TikTok reports API failures in the body of a 200, with `error.code` set to
  // anything but "ok". It was never checked, so a failed read was all zeros.
  if (data.error?.code && data.error.code !== 'ok') {
    throw new MetricsUnavailableError('tiktok', 200, data.error.code);
  }

  const video = data.data?.videos?.[0];
  // An empty list is a deleted or private video, not one with no views.
  if (!video) return unreadablePost('not_found');

  return {
    likes: video?.like_count ?? 0,
    comments: video?.comment_count ?? 0,
    shares: video?.share_count ?? 0,
    impressions: video?.view_count ?? 0,
    // view_count is views. Same field name as LinkedIn impressions, different
    // quantity — the basis is what stops them being added together.
    basis: { impressions: 'views' },
  };
}
