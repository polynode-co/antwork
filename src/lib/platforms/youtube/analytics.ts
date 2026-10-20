import type { SocialAccount } from '@/types/database';
import { refreshYouTubeToken } from './token';

/**
 * Per-video lifetime numbers the Data API does not have, from the YouTube
 * Analytics API: `GET youtubeanalytics.googleapis.com/v2/reports` (the "basic
 * user activity" report: no dimensions, `filters=video==ID`), behind
 * `yt-analytics.readonly`.
 * https://developers.google.com/youtube/analytics/reference/reports/query
 * https://developers.google.com/youtube/analytics/metrics
 * https://developers.google.com/youtube/analytics/channel_reports
 *
 *   estimatedMinutesWatched  -> watchTimeSeconds (x 60)
 *   shares                   -> shares
 *   subscribersGained        -> follows
 *
 * `averageViewDuration` is not asked for: average watch time is derived from
 * watch time over views (`averageWatchSeconds`), never stored.
 *
 * One request per video per refresh. The `video` filter takes up to 500 ids,
 * but with no dimension the report sums them into one row, and the per-video
 * report (`dimensions=video`, "top videos") documents no `video` filter, so
 * the refresh asks per post rather than rely on an undocumented combination.
 * The refresh cadence (`refresh-cadence.ts`) already bounds how often each
 * post is read.
 */
export type YouTubeAnalyticsOutcome =
  | { kind: 'measured'; watchTimeSeconds: number; shares: number; follows: number }
  /** The token was not granted `yt-analytics.readonly`. */
  | { kind: 'requires_scope' }
  /** Asked and could not read it. A bounded code, never a message. */
  | { kind: 'unreadable'; reason: string };

const ANALYTICS_URL = 'https://youtubeanalytics.googleapis.com/v2/reports';
const METRICS = ['estimatedMinutesWatched', 'shares', 'subscribersGained'] as const;
const TIMEOUT_MS = 15_000;

/**
 * Data cannot exist before YouTube did; used when the publish date is unknown.
 * Any start before the video's upload covers its whole life.
 */
const EARLIEST_START = '2005-04-23';

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function youtubeAnalyticsUrl(
  account: Pick<SocialAccount, 'accountId'>,
  videoId: string,
  options: { publishedAt?: Date; now?: Date } = {},
): string {
  const now = options.now ?? new Date();
  // Analytics days are US Pacific; two days of slack keeps the upload day in.
  const start = options.publishedAt
    ? isoDate(new Date(options.publishedAt.getTime() - 2 * 864e5))
    : EARLIEST_START;
  const channel = account.accountId?.startsWith('UC') ? account.accountId : 'MINE';
  const params = new URLSearchParams({
    ids: `channel==${channel}`,
    startDate: start,
    endDate: isoDate(now),
    metrics: METRICS.join(','),
    filters: `video==${videoId}`,
  });
  return `${ANALYTICS_URL}?${params.toString()}`;
}

/**
 * Whether a 403 is Google refusing for want of a scope, as opposed to the API
 * being off in the project (`accessNotConfigured`) or the channel not being
 * the token's. Google sends either the legacy `errors[].reason` or the newer
 * `details[].reason`.
 */
export function isInsufficientScope(body: unknown): boolean {
  const error = (body as { error?: Record<string, unknown> } | null)?.error;
  if (!error) return false;
  const reasons: unknown[] = [
    ...((error.errors as Array<{ reason?: unknown }> | undefined) ?? []).map((e) => e?.reason),
    ...((error.details as Array<{ reason?: unknown }> | undefined) ?? []).map((d) => d?.reason),
  ];
  return reasons.some((r) => r === 'insufficientPermissions' || r === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT');
}

export function mapYouTubeAnalytics(body: unknown): YouTubeAnalyticsOutcome {
  const table = body as {
    columnHeaders?: Array<{ name?: string }>;
    rows?: unknown[][];
  } | null;
  const headers = table?.columnHeaders?.map((h) => h?.name) ?? [];
  // "If no data exists, rows is omitted": the query was answered and the
  // video has nothing recorded yet. Analytics lags a day or two, so a new
  // upload reads 0 here and its first numbers land on the day they appear.
  const row = table?.rows?.[0] ?? [];
  const value = (name: (typeof METRICS)[number]): number | null => {
    if (!table?.rows?.length) return 0;
    const i = headers.indexOf(name);
    const raw = i >= 0 ? row[i] : undefined;
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null;
  };
  const minutes = value('estimatedMinutesWatched');
  const shares = value('shares');
  const follows = value('subscribersGained');
  if (minutes === null || shares === null || follows === null) {
    return { kind: 'unreadable', reason: 'analytics_shape' };
  }
  return {
    kind: 'measured',
    watchTimeSeconds: Math.round(minutes * 60),
    shares: Math.round(shares),
    follows: Math.round(follows),
  };
}

async function query(url: string, token: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // error-reporting: log-only — an unparseable body is mapped from its status
  const body = (await res.json().catch(() => null)) as unknown;
  return { status: res.status, body };
}

/** Never throws: an Analytics failure must not cost the Data API numbers. */
export async function fetchYouTubeVideoAnalytics(
  account: SocialAccount,
  videoId: string,
  options: { publishedAt?: Date; now?: Date } = {},
): Promise<YouTubeAnalyticsOutcome> {
  if (!account.accessToken) return { kind: 'unreadable', reason: 'analytics_no_token' };
  const url = youtubeAnalyticsUrl(account, videoId, options);
  try {
    let res = await query(url, account.accessToken);
    if (res.status === 401 && account.refreshToken) {
      res = await query(url, await refreshYouTubeToken(account));
    }
    if (res.status === 200) return mapYouTubeAnalytics(res.body);
    if (res.status === 403 && isInsufficientScope(res.body)) return { kind: 'requires_scope' };
    return { kind: 'unreadable', reason: `analytics_${res.status}` };
  } catch (error) {
    // error-reporting: log-only — a timeout or a dead refresh token; the
    // Analytics fields are carried forward and the next due tick reads again
    console.warn('[metrics] YouTube Analytics read failed:', error instanceof Error ? error.message : error);
    return { kind: 'unreadable', reason: 'analytics_error' };
  }
}
