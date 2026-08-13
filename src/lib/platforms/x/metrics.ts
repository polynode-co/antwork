import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshXToken, isXTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published X (Twitter) post.
 * Uses X API v2 tweet lookup with public_metrics and non_public_metrics fields.
 */
export async function fetchXMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<PostMetrics> {
  // Refresh token if needed
  if (isXTokenExpired(account) && account.refreshToken) {
    try {
      await refreshXToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`X token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  const fields = 'public_metrics,non_public_metrics';
  const url = `https://api.x.com/2/tweets/${platformPostId}?tweet.fields=${fields}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();

    // Retry with refreshed token on 401
    if (response.status === 401 && account.refreshToken) {
      const newToken = await refreshXToken(account);
      const retryResponse = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${newToken}` },
      });
      if (!retryResponse.ok) {
        throw new Error(`X API error (${retryResponse.status}): ${await retryResponse.text()}`);
      }
      const retryData = await retryResponse.json();
      return mapXMetrics(retryData);
    }

    throw new Error(`X API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  return mapXMetrics(data);
}

function mapXMetrics(data: {
  data?: {
    public_metrics?: {
      like_count?: number;
      reply_count?: number;
      retweet_count?: number;
      impression_count?: number;
      bookmark_count?: number;
      quote_count?: number;
    };
    non_public_metrics?: {
      impression_count?: number;
    };
  };
}): PostMetrics {
  const pub = data.data?.public_metrics;
  const nonPub = data.data?.non_public_metrics;

  return {
    likes: pub?.like_count ?? 0,
    comments: pub?.reply_count ?? 0,
    shares: (pub?.retweet_count ?? 0) + (pub?.quote_count ?? 0),
    impressions: nonPub?.impression_count ?? pub?.impression_count ?? 0,
    bookmarks: pub?.bookmark_count ?? 0,
  };
}
