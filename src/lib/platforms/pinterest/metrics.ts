import type { SocialAccount } from '@/types/database';
import {
  unreadablePost,
  type CumulativeMetricField,
  type MetricsFetchResult,
} from '../common/metrics-fetch';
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

  try {
    return await fetchWithToken(account.accessToken, platformPostId);
  } catch (error) {
    if (error instanceof PinterestUnauthorized && account.refreshToken) {
      return fetchWithToken(await refreshPinterestToken(account), platformPostId);
    }
    throw error;
  }
}

class PinterestUnauthorized extends Error {}

/**
 * One path, whichever token it runs with.
 *
 * The retry after a 401 used to be a second, shorter function that fetched
 * only the pin and never the analytics, so every token refresh wrote a read
 * with impressions and clicks unavailable and saves from a different source.
 */
async function fetchWithToken(
  accessToken: string,
  platformPostId: string
): Promise<MetricsFetchResult> {
  const headers = { 'Authorization': `Bearer ${accessToken}` };

  // The pin itself answers one question: does it still exist. Its body is not
  // read — `pin_metrics` is only returned when asked for, and mixing its
  // lifetime save count with the 30-day analytics below put two different
  // windows in one row.
  const pinResponse = await fetch(`https://api.pinterest.com/v5/pins/${platformPostId}`, {
    method: 'GET',
    headers,
  });

  if (pinResponse.status === 401) throw new PinterestUnauthorized('Pinterest API error (401)');
  if (pinResponse.status === 404) return unreadablePost('not_found');
  if (!pinResponse.ok) {
    throw new Error(`Pinterest API error (${pinResponse.status}): ${await pinResponse.text()}`);
  }

  let summary: { IMPRESSION?: number; PIN_CLICK?: number; SAVE?: number } | undefined;
  let failure: string | undefined;

  try {
    const endDate = new Date().toISOString().split('T')[0];
    const startDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const analyticsUrl = `https://api.pinterest.com/v5/pins/${platformPostId}/analytics?start_date=${startDate}&end_date=${endDate}&metric_types=IMPRESSION,PIN_CLICK,SAVE`;
    const analyticsResponse = await fetch(analyticsUrl, { method: 'GET', headers });

    if (analyticsResponse.ok) {
      const analyticsData = await analyticsResponse.json() as {
        all?: { summary_metrics?: { IMPRESSION?: number; PIN_CLICK?: number; SAVE?: number } };
      };
      summary = analyticsData.all?.summary_metrics;
    } else {
      // A failed analytics call used to leave impressions, clicks and saves at
      // their initial 0 and count the read as a success.
      failure = `analytics_${analyticsResponse.status}`;
      console.warn(`Pinterest analytics returned ${analyticsResponse.status} for pin ${platformPostId}`);
    }
  } catch (error) {
    // error-reporting: log-only — recorded as `unavailableReason` below, which
    // the refresh run tallies per platform
    failure = 'analytics_error';
    console.warn(`Pinterest analytics not available for pin ${platformPostId}:`, error);
  }

  const unavailable: CumulativeMetricField[] = [];
  if (typeof summary?.IMPRESSION !== 'number') unavailable.push('impressions');
  if (typeof summary?.PIN_CLICK !== 'number') unavailable.push('clicks');
  if (typeof summary?.SAVE !== 'number') unavailable.push('saves');

  return {
    // Pinterest API v5 exposes no likes, comments or shares. These stay 0 only
    // because PostMetrics requires them; the capability table marks all three
    // unsupported, applyMonotonicGuard drops them before they reach Firestore,
    // and the UI renders a dash.
    likes: 0,
    comments: 0,
    shares: 0,
    // All three are a ROLLING 30-DAY WINDOW, not lifetime counters — they
    // shrink as a pin ages, which the monotonic guard then freezes at the
    // running maximum. Named so nothing sums them with a lifetime metric.
    impressions: summary?.IMPRESSION ?? 0,
    saves: summary?.SAVE ?? 0,
    clicks: summary?.PIN_CLICK ?? 0,
    basis: { impressions: 'reach_30d' },
    ...(unavailable.length
      ? { unavailable, unavailableReason: failure ?? 'partial_analytics' }
      : {}),
  };
}
