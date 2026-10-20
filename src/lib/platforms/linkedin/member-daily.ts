import type { SocialAccount } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';
import { MetricsUnavailableError } from '../common/metrics-fetch';
import { clampFrom, type PlatformDaily } from '../common/daily';

/**
 * Impressions a LinkedIn member earned on each UTC day, across ALL their posts,
 * plus their reactions + comments + reshares as `engagement`.
 *
 * This is the number LinkedIn's own Content analytics chart plots ("Daily data
 * is recorded in UTC"), and the only source of it: LinkedIn does not serve
 * daily impressions for a single post ("Daily impression metrics are not
 * supported if given entity is post"), so the per-post snapshot series can
 * only ever estimate it. The `me` finder can.
 *
 * Personal accounts only; pages use `fetchLinkedInOrgDailyImpressions` below.
 *
 * One request covers the whole range: verified on prd 2026-10-10, a 648-day
 * window came back in a single response with every day present, zeros
 * included, despite `paging.count` reading 10.
 */
export async function fetchLinkedInMemberDailyImpressions(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  await ensureFreshToken(account);
  if (!account.accessToken) {
    throw new MetricsUnavailableError('linkedin', 401, 'no access token');
  }

  // Engagement is three more series of the same finder. Best-effort: if any
  // of them is refused, the impressions still stand and the engagement chart
  // estimates this account instead.
  const token = account.accessToken;
  const optional = (type: 'REACTION' | 'COMMENT' | 'RESHARE') =>
    memberDailySeries(token, type, window).catch((error: unknown) => {
      // error-reporting: log-only — this account falls back to the estimate
      console.warn(`LinkedIn member daily ${type} unavailable:`, error);
      return null;
    });
  const [series, ...parts] = await Promise.all([
    memberDailySeries(token, 'IMPRESSION', window),
    optional('REACTION'),
    optional('COMMENT'),
    optional('RESHARE'),
  ]);

  let engagement: Map<string, number> | undefined;
  if (parts.every((part): part is Map<string, number> => part !== null)) {
    engagement = new Map();
    for (const part of parts) {
      for (const [key, count] of part) engagement.set(key, (engagement.get(key) ?? 0) + count);
    }
  }
  return { series, engagement, fromKey: window.fromKey };
}

/**
 * One `memberCreatorPostAnalytics` daily series. Reactions, comments and
 * reshares come back in the same shape as impressions (verified on prd
 * 2026-10-10).
 */
async function memberDailySeries(
  accessToken: string,
  queryType: 'IMPRESSION' | 'REACTION' | 'COMMENT' | 'RESHARE',
  window: { fromKey: string; toKey: string }
): Promise<Map<string, number>> {
  // `end` is exclusive, so the day after `toKey` makes the window inclusive.
  const end = new Date(`${window.toKey}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const start = new Date(`${window.fromKey}T00:00:00Z`);
  const part = (d: Date) => `(day:${d.getUTCDate()},month:${d.getUTCMonth() + 1},year:${d.getUTCFullYear()})`;

  const url =
    `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=me&queryType=${queryType}&aggregation=DAILY` +
    `&dateRange=(start:${part(start)},end:${part(end)})`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_API_VERSION,
    },
  });
  if (!res.ok) {
    throw new MetricsUnavailableError('linkedin', res.status, `member daily ${queryType.toLowerCase()}`);
  }

  const data = (await res.json()) as {
    elements?: Array<{ count?: number; dateRange?: { start?: { year: number; month: number; day: number } } }>;
  };
  const out = new Map<string, number>();
  for (const el of data.elements ?? []) {
    const s = el.dateRange?.start;
    if (!s || typeof el.count !== 'number') continue;
    const key = `${s.year}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`;
    out.set(key, (out.get(key) ?? 0) + el.count);
  }
  return out;
}

/**
 * Impressions a LinkedIn Page's posts earned each UTC day, and their likes +
 * comments + shares from the same response.
 *
 * `organizationalEntityShareStatistics` with a DAY time interval, the page-level
 * equivalent of the member `me` finder. The interval may span at most 14 months
 * ("Start time and end time must be less than 14 months apart", prd
 * 2026-10-10), so older days fall back to the estimate via `fromKey`.
 */
export async function fetchLinkedInOrgDailyImpressions(
  account: SocialAccount,
  window: { fromKey: string; toKey: string }
): Promise<PlatformDaily> {
  await ensureFreshToken(account);
  if (!account.accessToken || !account.accountId) {
    throw new MetricsUnavailableError('linkedin', 401, 'no access token');
  }
  const fromKey = clampFrom(window.fromKey, 400);
  const start = Date.parse(`${fromKey}T00:00:00Z`);
  const end = Date.parse(`${window.toKey}T00:00:00Z`) + 86400000;
  const org = encodeURIComponent(`urn:li:organization:${account.accountId}`);
  const url =
    'https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity' +
    `&organizationalEntity=${org}&timeIntervals=(timeRange:(start:${start},end:${end}),timeGranularityType:DAY)`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': LINKEDIN_API_VERSION,
    },
  });
  if (!res.ok) throw new MetricsUnavailableError('linkedin', res.status, 'page daily impressions');

  const data = (await res.json()) as {
    elements?: Array<{
      timeRange?: { start?: number };
      totalShareStatistics?: {
        impressionCount?: number;
        likeCount?: number;
        commentCount?: number;
        shareCount?: number;
      };
    }>;
  };
  const series = new Map<string, number>();
  const engagement = new Map<string, number>();
  for (const el of data.elements ?? []) {
    const at = el.timeRange?.start;
    const stats = el.totalShareStatistics;
    if (typeof at !== 'number' || !stats) continue;
    const key = new Date(at).toISOString().split('T')[0];
    if (typeof stats.impressionCount === 'number') series.set(key, stats.impressionCount);
    // Not LinkedIn's own `engagement`, which is a rate and counts clicks.
    engagement.set(key, (stats.likeCount ?? 0) + (stats.commentCount ?? 0) + (stats.shareCount ?? 0));
  }
  return { series, engagement, fromKey };
}

async function ensureFreshToken(account: SocialAccount): Promise<void> {
  if (!isTokenExpired(account, 5) || !account.refreshToken) return;
  try {
    await refreshLinkedInToken(account);
  } catch (error) {
    // error-reporting: log-only — the read fails on its own if the token
    // really is dead, and the caller falls back to the estimate
    console.warn('LinkedIn token refresh failed for daily impressions:', error);
  }
}
