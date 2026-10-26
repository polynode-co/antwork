import type { SocialAccount } from '@/types/database';
import {
  unreadablePost,
  type CumulativeMetricField,
  type MetricsFetchContext,
  type MetricsFetchResult,
} from '../common/metrics-fetch';
import { refreshPinterestToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published Pinterest pin.
 * Uses Pinterest API v5 — pin details + analytics endpoint.
 *
 * Note: Pinterest doesn't expose likes or comments via API v5.
 * Available metrics: impressions, saves, pin clicks, outbound clicks, profile
 * visits and follows (the last two not on video pins).
 * Analytics data takes 24-48h to populate for new pins.
 */
export async function fetchPinterestMetrics(
  account: SocialAccount,
  platformPostId: string,
  context: MetricsFetchContext = {},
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
    return await fetchWithToken(account.accessToken, platformPostId, context);
  } catch (error) {
    if (error instanceof PinterestUnauthorized && account.refreshToken) {
      return fetchWithToken(await refreshPinterestToken(account), platformPostId, context);
    }
    throw error;
  }
}

class PinterestUnauthorized extends Error {}

/**
 * How far back the analytics call reaches.
 *
 * Pinterest allows up to 90 days (`start_date` "cannot be more than 90 days
 * back from today"). Widening to 90 changes no stored number today: the
 * refresh stops reading a post at METRICS_MAX_AGE_DAYS (30), so every pin we
 * read is younger than this window and the summary already covers its whole
 * life. It is kept at 30 because the reach basis is labelled for it
 * (`reach_30d`, "Reach, last 30 days"); widening would relabel every stored
 * Pinterest row for no gain in accuracy. If the refresh horizon ever grows
 * past this window, these counters become windowed and stop being diffable;
 * `platform-metric-capabilities.test.ts` fails first.
 * https://developers.pinterest.com/docs/api/v5/pins-analytics
 */
export const PINTEREST_ANALYTICS_WINDOW_DAYS = 30;

type PinSummary = Partial<Record<
  'IMPRESSION' | 'PIN_CLICK' | 'SAVE' | 'OUTBOUND_CLICK' | 'PROFILE_VISIT' | 'USER_FOLLOW',
  number
>>;

/** Pinterest metric name -> the field we store it in. */
const PIN_METRIC_TO_FIELD = {
  IMPRESSION: 'impressions',
  PIN_CLICK: 'clicks',
  SAVE: 'saves',
  OUTBOUND_CLICK: 'linkClicks',
  PROFILE_VISIT: 'profileVisits',
  USER_FOLLOW: 'follows',
} as const satisfies Record<keyof PinSummary, CumulativeMetricField>;

/** What this call read before outbound clicks, profile visits and follows. */
const BASE_METRICS: Array<keyof PinSummary> = ['IMPRESSION', 'PIN_CLICK', 'SAVE'];

/**
 * Pinterest's metric_types is one of two enums: standard pins
 * (`StandardPinMetricTypes`) and video pins (`VideoPinMetricTypes`). The video
 * set has OUTBOUND_CLICK but no PROFILE_VISIT or USER_FOLLOW, so a video pin
 * asks for less and names those two as not existing for its type.
 */
function metricsFor(isVideo: boolean | undefined): Array<keyof PinSummary> {
  return isVideo
    ? [...BASE_METRICS, 'OUTBOUND_CLICK']
    : [...BASE_METRICS, 'OUTBOUND_CLICK', 'PROFILE_VISIT', 'USER_FOLLOW'];
}

/**
 * One path, whichever token it runs with.
 *
 * The retry after a 401 used to be a second, shorter function that fetched
 * only the pin and never the analytics, so every token refresh wrote a read
 * with impressions and clicks unavailable and saves from a different source.
 */
async function fetchWithToken(
  accessToken: string,
  platformPostId: string,
  context: MetricsFetchContext,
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

  let summary: PinSummary | undefined;
  let failure: string | undefined;
  let isVideo = context.isVideo === true;
  let requested = metricsFor(isVideo);

  const now = context.now ?? new Date();
  const endDate = now.toISOString().split('T')[0];
  const startDate = new Date(now.getTime() - PINTEREST_ANALYTICS_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .split('T')[0];
  const analyticsUrl = (metricTypes: Array<keyof PinSummary>) =>
    `https://api.pinterest.com/v5/pins/${platformPostId}/analytics?start_date=${startDate}&end_date=${endDate}&metric_types=${metricTypes.join(',')}`;

  try {
    let analyticsResponse = await fetch(analyticsUrl(requested), { method: 'GET', headers });

    // A 400 on the standard set is most likely a video pin the media URL did
    // not reveal: PROFILE_VISIT and USER_FOLLOW are not in the video enum.
    // Retry once with the video set, which every pin type accepts, so the new
    // metrics can never cost the three this call has always read.
    if (analyticsResponse.status === 400 && !isVideo) {
      console.warn(`Pinterest analytics refused the standard metric set for pin ${platformPostId}; retrying as a video pin`);
      isVideo = true;
      requested = metricsFor(true);
      analyticsResponse = await fetch(analyticsUrl(requested), { method: 'GET', headers });
    }

    if (analyticsResponse.ok) {
      const analyticsData = await analyticsResponse.json() as {
        all?: { summary_metrics?: PinSummary };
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
  for (const metric of requested) {
    if (typeof summary?.[metric] !== 'number') unavailable.push(PIN_METRIC_TO_FIELD[metric]);
  }

  const result: MetricsFetchResult = {
    // Pinterest API v5 exposes no likes, comments or shares. These stay 0 only
    // because PostMetrics requires them; the capability table marks all three
    // unsupported, applyMonotonicGuard drops them before they reach Firestore,
    // and the UI renders a dash.
    likes: 0,
    comments: 0,
    shares: 0,
    // All of these cover PINTEREST_ANALYTICS_WINDOW_DAYS, which is at least
    // the pin's whole tracked life; see that constant. Impressions keep the
    // `reach_30d` basis so nothing sums them with a lifetime metric elsewhere.
    impressions: summary?.IMPRESSION ?? 0,
    saves: summary?.SAVE ?? 0,
    clicks: summary?.PIN_CLICK ?? 0,
    basis: { impressions: 'reach_30d' },
    ...(isVideo ? { inapplicable: ['profileVisits', 'follows'] as CumulativeMetricField[] } : {}),
    ...(unavailable.length
      ? { unavailable, unavailableReason: failure ?? 'partial_analytics' }
      : {}),
  };
  for (const metric of ['OUTBOUND_CLICK', 'PROFILE_VISIT', 'USER_FOLLOW'] as const) {
    const value = summary?.[metric];
    if (requested.includes(metric) && typeof value === 'number') result[PIN_METRIC_TO_FIELD[metric]] = value;
  }
  return result;
}
