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
 *
 * `page_post_engagements` rides along as `engagement`: reactions, comments,
 * shares and clicks on the Page's posts, the figure Meta's Page insights calls
 * post engagements. It counts clicks, which no other platform's engagement here
 * does; Meta does not split them out by day.
 */
export async function fetchFacebookPageDailyViews(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  if (!account.accessToken || !account.accountId) {
    throw new MetricsUnavailableError('facebook', 401, 'no page token');
  }

  const series = new Map<string, number>();
  const engagement = new Map<string, number>();
  for (const [from, to] of dayChunks(window.fromKey, window.toKey, 90)) {
    const url =
      `https://graph.facebook.com/${FB_API_VERSION}/${account.accountId}/insights` +
      `?metric=page_media_view,page_post_engagements&period=day&since=${addDays(from, -1)}&until=${addDays(to, 2)}` +
      `&access_token=${account.accessToken}`;
    const res = await fetch(url);
    if (!res.ok) throw new MetricsUnavailableError('facebook', res.status, 'page daily views');
    const data = (await res.json()) as {
      data?: Array<{ name?: string; values?: Array<{ value?: number; end_time?: string }> }>;
    };
    for (const metric of data.data ?? []) {
      const target = metric.name === 'page_post_engagements' ? engagement : metric.name === 'page_media_view' ? series : null;
      if (!target) continue;
      for (const v of metric.values ?? []) {
        if (typeof v.value !== 'number' || !v.end_time) continue;
        const key = metaDayKey(v.end_time);
        if (key >= window.fromKey && key <= window.toKey) target.set(key, v.value);
      }
    }
  }
  return { series, engagement, fromKey: window.fromKey };
}
