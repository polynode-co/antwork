import type { SocialAccount } from '@/types/database';
import { MetricsUnavailableError } from '../common/metrics-fetch';
import { addDays, dayChunks, metaDayKey, type PlatformDaily } from '../common/daily';
import { isInstagramTokenExpired, refreshInstagramToken } from './token';

const IG_API_VERSION = 'v23.0';

/**
 * Accounts an Instagram professional account reached each day (`reach`).
 *
 * Reach, not views: Instagram's account-level `views` only comes as a single
 * total for a range (`metric_type=total_value`; as a `period=day` series it
 * returns an empty list), so a daily views figure would cost one request per
 * day. `reach` is a real daily series. The chart labels Instagram's bars as
 * reach for that reason. Chunked at 30 days, padded a day either side for
 * Meta's Pacific-time day boundaries.
 */
export async function fetchInstagramDailyReach(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  if (isInstagramTokenExpired(account) && account.accessToken) {
    try {
      await refreshInstagramToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the caller falls back to the estimate
      console.warn('Instagram token refresh failed for daily reach:', error);
    }
  }
  if (!account.accessToken || !account.accountId) {
    throw new MetricsUnavailableError('instagram', 401, 'no access token');
  }
  const host = account.loginType === 'instagram_business_login' ? 'https://graph.instagram.com' : 'https://graph.facebook.com';

  const series = new Map<string, number>();
  for (const [from, to] of dayChunks(window.fromKey, window.toKey, 27)) {
    const url =
      `${host}/${IG_API_VERSION}/${account.accountId}/insights` +
      `?metric=reach&period=day&since=${addDays(from, -1)}&until=${addDays(to, 2)}` +
      `&access_token=${account.accessToken}`;
    const res = await fetch(url);
    if (!res.ok) throw new MetricsUnavailableError('instagram', res.status, 'account daily reach');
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
