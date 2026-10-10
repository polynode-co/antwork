import type { SocialAccount } from '@/types/database';
import { isTokenExpired } from '../common/token-utils';
import { MetricsUnavailableError } from '../common/metrics-fetch';
import { clampFrom, type PlatformDaily } from '../common/daily';
import { getPinterestApiBaseUrl, refreshPinterestToken } from './token';

/**
 * Impressions a Pinterest account's pins earned each day.
 *
 * `user_account/analytics` answers for the last 90 days only ("You can only get
 * data from the last 90 days", checked on prd 2026-10-10); older days are left
 * to the snapshot estimate via `fromKey`. The most recent days come back as
 * `data_status: PROCESSING` and can still rise; they are Pinterest's current
 * figure, the same one its own analytics shows.
 *
 * Saves ride along as `engagement`. Pins have no likes or comments counter, and
 * a save is Pinterest's share; its own ENGAGEMENT metric also counts pin
 * clicks, which would dwarf every other platform's likes + comments + shares.
 */
export async function fetchPinterestDailyImpressions(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  const fromKey = clampFrom(window.fromKey, 89);
  if (fromKey > window.toKey) return { series: new Map(), fromKey };

  let token = account.accessToken;
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      token = await refreshPinterestToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the caller falls back to the estimate
      console.warn('Pinterest token refresh failed for daily impressions:', error);
    }
  }
  if (!token) throw new MetricsUnavailableError('pinterest', 401, 'no access token');

  const url =
    `${getPinterestApiBaseUrl()}/v5/user_account/analytics` +
    `?start_date=${fromKey}&end_date=${window.toKey}&metric_types=IMPRESSION,SAVE`;
  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 && account.refreshToken) {
    token = await refreshPinterestToken(account);
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (!res.ok) throw new MetricsUnavailableError('pinterest', res.status, 'account daily impressions');

  const data = (await res.json()) as {
    all?: { daily_metrics?: Array<{ date?: string; metrics?: { IMPRESSION?: number; SAVE?: number } }> };
  };
  const series = new Map<string, number>();
  const engagement = new Map<string, number>();
  for (const day of data.all?.daily_metrics ?? []) {
    const value = day.metrics?.IMPRESSION;
    if (day.date && typeof value === 'number') series.set(day.date, value);
    const saves = day.metrics?.SAVE;
    if (day.date && typeof saves === 'number') engagement.set(day.date, saves);
  }
  return { series, engagement, fromKey };
}
