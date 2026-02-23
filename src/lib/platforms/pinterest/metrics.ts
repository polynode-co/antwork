import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshPinterestToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published Pinterest pin.
 * Uses Pinterest API v5 — pin analytics endpoint.
 */
export async function fetchPinterestMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<PostMetrics> {
  // Pinterest tokens expire relatively quickly, refresh if within 5 minutes
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshPinterestToken(account);
    } catch (error) {
      console.warn(`Pinterest token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Pinterest access token found for account: ${account.accountName}`);
  }

  // Fetch pin details for save count
  const pinUrl = `https://api.pinterest.com/v5/pins/${platformPostId}`;
  const pinResponse = await fetch(pinUrl, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
    },
  });

  if (!pinResponse.ok) {
    const errorText = await pinResponse.text();

    if (pinResponse.status === 401 && account.refreshToken) {
      const newToken = await refreshPinterestToken(account);
      return fetchWithToken(newToken, platformPostId);
    }

    throw new Error(`Pinterest API error (${pinResponse.status}): ${errorText}`);
  }

  const pinData = await pinResponse.json() as {
    pin_metrics?: {
      save_count?: number;
    };
  };

  // Fetch pin analytics for impressions and clicks
  let impressions = 0;
  let clicks = 0;

  try {
    const endDate = new Date().toISOString().split('T')[0];
    const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const analyticsUrl = `https://api.pinterest.com/v5/pins/${platformPostId}/analytics?start_date=${startDate}&end_date=${endDate}&metric_types=IMPRESSION,PIN_CLICK,SAVE`;
    const analyticsResponse = await fetch(analyticsUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
      },
    });

    if (analyticsResponse.ok) {
      const analyticsData = await analyticsResponse.json() as {
        all?: {
          summary_metrics?: {
            IMPRESSION?: number;
            PIN_CLICK?: number;
            SAVE?: number;
          };
        };
      };

      const summary = analyticsData.all?.summary_metrics;
      if (summary) {
        impressions = summary.IMPRESSION ?? 0;
        clicks = summary.PIN_CLICK ?? 0;
      }
    }
  } catch (error) {
    console.warn(`Pinterest analytics not available for pin ${platformPostId}:`, error);
  }

  return {
    likes: 0, // Pinterest doesn't have likes
    comments: 0, // Comments not exposed via API v5
    shares: 0,
    impressions,
    saves: pinData.pin_metrics?.save_count ?? 0,
    clicks: clicks || undefined,
  };
}

async function fetchWithToken(
  accessToken: string,
  platformPostId: string
): Promise<PostMetrics> {
  const headers = { 'Authorization': `Bearer ${accessToken}` };

  const pinResponse = await fetch(`https://api.pinterest.com/v5/pins/${platformPostId}`, {
    method: 'GET',
    headers,
  });

  if (!pinResponse.ok) {
    throw new Error(`Pinterest API error (${pinResponse.status}): ${await pinResponse.text()}`);
  }

  const pinData = await pinResponse.json() as {
    pin_metrics?: { save_count?: number };
  };

  return {
    likes: 0,
    comments: 0,
    shares: 0,
    impressions: 0,
    saves: pinData.pin_metrics?.save_count ?? 0,
  };
}
