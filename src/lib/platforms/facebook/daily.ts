import type { SocialAccount } from '@/types/database';
import { MetricsUnavailableError } from '../common/metrics-fetch';
import { addDays, dayChunks, metaDayKey, type PlatformDaily } from '../common/daily';

const FB_API_VERSION = 'v21.0';

/**
 * Views a Facebook Page's content earned each day (`page_media_view`).
 *
 * `page_impressions` and its siblings were retired by Meta and now answer
 * "(#100) The value must be a valid insights metric" (checked on prd
 * 2026-10-10); `page_media_view` is the replacement Meta's own Page insights
 * plots. One request may span at most 93 days, so longer windows are chunked,
 * each padded a day either side because Meta's day boundaries are Pacific time.
 */
export async function fetchFacebookPageDailyViews(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  if (!account.accessToken || !account.accountId) {
    throw new MetricsUnavailableError('facebook', 401, 'no page token');
  }

  const series = new Map<string, number>();
  for (const [from, to] of dayChunks(window.fromKey, window.toKey, 90)) {
    const url =
      `https://graph.facebook.com/${FB_API_VERSION}/${account.accountId}/insights` +
      `?metric=page_media_view&period=day&since=${addDays(from, -1)}&until=${addDays(to, 2)}` +
      `&access_token=${account.accessToken}`;
    const res = await fetch(url);
    if (!res.ok) throw new MetricsUnavailableError('facebook', res.status, 'page daily views');
    const data = (await res.json()) as {
      data?: Array<{ values?: Array<{ value?: number; end_time?: string }> }>;
    };
    for (const v of data.data?.[0]?.values ?? []) {
      if (typeof v.value !== 'number' || !v.end_time) continue;
      const key = metaDayKey(v.end_time);
      if (key >= window.fromKey && key <= window.toKey) series.set(key, v.value);
    }
  }
  return { series, fromKey: window.fromKey };
}
