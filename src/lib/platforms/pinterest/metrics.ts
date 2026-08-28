import type { SocialAccount } from '@/types/database';
import type { MetricsFetchResult } from '../common/metrics-fetch';
import { refreshPinterestToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published Pinterest pin.
 * Uses Pinterest API v5 — pin details + analytics endpoint.
 *
 * Note: Pinterest doesn't expose likes or comments via API v5.
 * Available metrics: impressions, saves, clicks.
 * Analytics data takes 24-48h to populate for new pins.
 */
export async function fetchPinterestMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Pinterest tokens expire relatively quickly, refresh if within 5 minutes
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshPinterestToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`Pinterest token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Pinterest access token found for account: ${account.accountName}`);
  }

  const headers = { 'Authorization': `Bearer ${account.accessToken}` };

  // Fetch pin details for save count
  const pinUrl = `https://api.pinterest.com/v5/pins/${platformPostId}`;
  const pinResponse = await fetch(pinUrl, { method: 'GET', headers });

  if (!pinResponse.ok) {
    const errorText = await pinResponse.text();

    if (pinResponse.status === 401 && account.refreshToken) {
      const newToken = await refreshPinterestToken(account);
      return fetchWithToken(newToken, platformPostId);
    }

    throw new Error(`Pinterest API error (${pinResponse.status}): ${errorText}`);
  }

  const pinData = await pinResponse.json() as {
    pin_metrics?: { save_count?: number };
  };

  // Fetch pin analytics for impressions and clicks
  let impressions = 0;
  let clicks = 0;
  let saves = pinData.pin_metrics?.save_count ?? 0;

  try {
    const endDate = new Date().toISOString().split('T')[0];
    const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const analyticsUrl = `https://api.pinterest.com/v5/pins/${platformPostId}/analytics?start_date=${startDate}&end_date=${endDate}&metric_types=IMPRESSION,PIN_CLICK,SAVE`;
    const analyticsResponse = await fetch(analyticsUrl, { method: 'GET', headers });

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
        // Use analytics save count if pin_metrics didn't have it
        if (saves === 0) saves = summary.SAVE ?? 0;
      }
    }
  } catch (error) {
    // error-reporting: log-only — insights are unavailable for several post types
    // by design
    console.warn(`Pinterest analytics not available for pin ${platformPostId}:`, error);
  }

  return {
    // Pinterest API v5 exposes no likes, comments or shares. These stay 0 only
    // because PostMetrics requires them; the capability table marks all three
    // unsupported, applyMonotonicGuard drops them before they reach Firestore,
    // and the UI renders a dash. Previously they were stored and displayed
    // beside real counts from other platforms.
    likes: 0,
    comments: 0,
    shares: 0,
    impressions,
    saves,
    clicks,
    // A ROLLING 30-DAY WINDOW, not a lifetime counter — it shrinks as a pin
    // ages, which the monotonic guard then freezes at the running maximum,
    // permanently zeroing later daily deltas. Named so nothing sums it with a
    // lifetime metric and so no engagement rate is computed against it.
    basis: { impressions: 'reach_30d' },
  };
}

async function fetchWithToken(
  accessToken: string,
  platformPostId: string
): Promise<MetricsFetchResult> {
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
    // This path only fetches the pin, never the analytics endpoint, so it knows
    // nothing about impressions or clicks. It used to return `impressions: 0`
    // unconditionally — a fabricated zero written on every token refresh, which
    // the rollup then read as a real day of zero reach.
    unavailable: ['impressions', 'clicks'],
  };
}
