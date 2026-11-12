import type { buildWorkspacePerformance } from '@/lib/metrics/performance';
import { toTabular, type ColumnType, type Table } from '@/lib/metrics/engagement-history';
import type { ReadbackGap } from '@/lib/metrics/readback-gap';

/**
 * MCP `get_performance`'s table, from `buildWorkspacePerformance`'s report:
 * one row per published post, a measured number or null in every cell, never
 * a substituted zero. A port of the shaping in the agent's `get_performance`
 * (`server.py`), kept to its exact output
 * (`test/fixtures/performance-table-contract.json`). Behind the internal
 * `performance-table` route.
 */

type Report = Awaited<ReturnType<typeof buildWorkspacePerformance>>;
type Row = Record<string, unknown>;

const EXTRA_METRIC_COLUMNS = [
  'reach',
  'saves',
  'clicks',
  'bookmarks',
  'linkClicks',
  'profileVisits',
  'follows',
  'watchTimeSeconds',
  // X quote posts, also inside `shares`.
  'quotes',
] as const;

export const PERFORMANCE_FIELDS: ReadonlyArray<[string, ColumnType]> = [
  ['postId', 'STRING'],
  ['text', 'STRING'],
  ['platform', 'STRING'],
  ['goal', 'STRING'],
  ['publishedAt', 'TIMESTAMP'],
  ['likes', 'INTEGER'],
  ['comments', 'INTEGER'],
  ['shares', 'INTEGER'],
  ['impressions', 'INTEGER'],
  ['reachBasis', 'STRING'],
  ...EXTRA_METRIC_COLUMNS.map((f): [string, ColumnType] => [f, 'INTEGER']),
  ['avgWatchTimeSeconds', 'FLOAT'],
  ['totalEngagement', 'INTEGER'],
  ['degraded', 'STRING'],
  ['awaitingPermission', 'STRING'],
];

const isDict = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A measured number, or null. */
function cell(metrics: Row, field: string): unknown {
  const c = isDict(metrics[field]) ? (metrics[field] as Row) : {};
  return c.state === 'measured' ? (c.value ?? null) : null;
}

export type PerformanceTable =
  | (Table & { platformTotals: unknown[]; message: string; empty: true })
  | (Table & { platformTotals: unknown; window: unknown });

/** `limit` is the tool's clamped row count (1-50). */
export function performanceTable(report: Report, limit: number): PerformanceTable {
  const rows = (report.rows ?? []) as unknown as Row[];
  if (!rows.length) {
    return {
      ...toTabular(PERFORMANCE_FIELDS, []),
      platformTotals: [],
      message: 'No published posts with metrics in this period.',
      empty: true,
    };
  }
  const flat = rows.slice(0, limit).map((row) => {
    const metrics = isDict(row.metrics) ? row.metrics : {};
    const impressions = isDict(metrics.impressions) ? (metrics.impressions as Row) : {};
    const awaiting = Object.entries(metrics)
      .filter(([, c]) => isDict(c) && c.state === 'awaiting_permission')
      .map(([f]) => f)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const degraded = Array.isArray(row.degraded) ? (row.degraded as unknown[]) : [];
    return {
      postId: row.postId ?? null,
      text: 'text' in row ? row.text : '',
      platform: row.platform || '',
      goal: row.goal || null,
      publishedAt: row.publishedAt ?? null,
      likes: cell(metrics, 'likes'),
      comments: cell(metrics, 'comments'),
      shares: cell(metrics, 'shares'),
      impressions: cell(metrics, 'impressions'),
      reachBasis: impressions.basis ?? null,
      ...Object.fromEntries(EXTRA_METRIC_COLUMNS.map((f) => [f, cell(metrics, f)])),
      avgWatchTimeSeconds: row.avgWatchTimeSeconds ?? null,
      totalEngagement: row.engagement ?? null,
      degraded: degraded.filter((f) => !awaiting.includes(f as string)).join(','),
      awaitingPermission: awaiting.join(','),
    };
  });
  return {
    ...toTabular(PERFORMANCE_FIELDS, flat as Row[] as never),
    platformTotals: report.platforms ?? [],
    window: report.window ?? null,
  };
}

export interface PerformanceCoverage {
  from: string | null;
  to: string | null;
  /** What `rows` and `platformTotals` count: posts Antwork published, nothing else. */
  scope: 'published_through_antwork';
  platforms: Array<{ platform: string; posts: number; impressionsMeasured: number; impressionsNotMeasured: number }>;
  /**
   * Per account, posts the platform listed in the window that were not
   * published through Antwork, when a stored read already says so. Absent
   * when nothing is known: absence is not "none".
   */
  notThroughAntwork?: ReadbackGap[];
  note: string;
}

/**
 * What `get_performance`'s numbers cover, said in the answer.
 *
 * On 2026-11-06 an AI compared this report's TikTok totals with the platform's
 * own list and with the per-day table, and reported Antwork's analytics as
 * broken: 5 posts against the 10 it saw on TikTok, and two different
 * "platformTotals" (lifetime sums per post, and the per-day table's sum of
 * daily changes) in one response. Each number was right for what it counts;
 * nothing said what that was. This says it.
 */
/** The names `coverage.note` uses for the answer it sits in: MCP get_performance's, or REST's. */
const COVERAGE_WORDS = {
  mcp: { totals: 'platformTotals', otherPosts: 'fetch_platform_posts', daily: 'daily.changeTotals add' },
  api: {
    totals: 'platforms',
    otherPosts: 'POST /api/v1/accounts/{id}/platform-posts:fetch',
    daily: 'GET /api/v1/analytics/daily adds',
  },
} as const;

export function performanceCoverage(
  report: Report,
  notThroughAntwork: ReadbackGap[] = [],
  surface: keyof typeof COVERAGE_WORDS = 'mcp',
): PerformanceCoverage {
  const words = COVERAGE_WORDS[surface];
  const rows = (report.rows ?? []) as unknown as Row[];
  const byPlatform = new Map<string, { posts: number; impressionsMeasured: number; impressionsNotMeasured: number }>();
  for (const row of rows) {
    const platform = String(row.platform || '');
    const entry = byPlatform.get(platform) ?? { posts: 0, impressionsMeasured: 0, impressionsNotMeasured: 0 };
    entry.posts += 1;
    const metrics = isDict(row.metrics) ? row.metrics : {};
    const impressions = isDict(metrics.impressions) ? (metrics.impressions as Row) : {};
    if (impressions.state === 'unsupported') {
      // Never measurable on this platform: neither measured nor missing.
    } else if (cell(metrics, 'impressions') !== null) entry.impressionsMeasured += 1;
    else entry.impressionsNotMeasured += 1;
    byPlatform.set(platform, entry);
  }
  const window = (report.window ?? {}) as { from?: string; to?: string };
  return {
    from: window.from ?? null,
    to: window.to ?? null,
    scope: 'published_through_antwork',
    platforms: [...byPlatform.entries()]
      .map(([platform, c]) => ({ platform, ...c }))
      .sort((a, b) => b.posts - a.posts || (a.platform < b.platform ? -1 : 1)),
    note:
      `rows and ${words.totals} count only posts published through Antwork in this window; posts made on the platform ` +
      `directly are not here (${words.otherPosts} reads them). ${words.totals} add each post's latest lifetime numbers ` +
      `and leave out a post not measured yet (impressionsNotMeasured), never counting it as 0. ${words.daily} ` +
      'the day-by-day growth of every tracked post, including posts published before the window, so the two totals ' +
      'measure different things and do not match.' +
      (notThroughAntwork.length
        ? ' notThroughAntwork counts, per account, posts the platform listed in this window that were not published ' +
          `through Antwork (from the read made at readAt); ${words.otherPosts} returns them with their metrics.`
        : ''),
    ...(notThroughAntwork.length ? { notThroughAntwork } : {}),
  };
}

/** `get_performance(format="table")`'s per-post columns, in sheet order. */
export const SHEET_COLUMNS = [
  'postId',
  'account',
  'platform',
  'publishedAt',
  'url',
  'likes',
  'comments',
  'shares',
  'impressions',
  'reach',
  'saves',
  'clicks',
] as const;

/** Its per-account columns. */
export const SHEET_FOLLOWER_COLUMNS = ['accountId', 'account', 'platform', 'followers', 'change', 'from', 'to'] as const;

export interface PerformanceSheet {
  format: 'table';
  window: { from: string | null; to: string | null };
  columns: readonly string[];
  rows: Array<Record<(typeof SHEET_COLUMNS)[number], unknown>>;
  rowCount: number;
  followerColumns: readonly string[];
  followers: Array<Record<(typeof SHEET_FOLLOWER_COLUMNS)[number], unknown>>;
  note: string;
  message?: string;
}

export const SHEET_NOTE =
  'One row per post published through Antwork in the window, each number its latest lifetime count. ' +
  'null means not measured or not reported by that platform, never 0. impressions counts what each platform calls ' +
  'views or impressions, so compare it within a platform. followers: the latest count in the window and its change ' +
  'from the first (null with a single reading).';

/**
 * The compact table for dashboards and sheets (`get_performance(format="table")`,
 * `GET /api/v1/analytics/performance?format=table`): the per-post rows of
 * `buildWorkspacePerformance` cut to the counters people paste, and each
 * account's follower count and change from the follower rows the report
 * already reads, so numbers for a dashboard or a weekly sheet need not be
 * copied out of the full report.
 * Pure: no reads of its own.
 */
export function performanceSheet(report: Report, followerRows: Row[], limit: number): PerformanceSheet {
  const accounts = new Map((report.accounts ?? []).map((a) => [a.id, a.name || a.handle || null]));
  const rows = ((report.rows ?? []) as unknown as Row[]).slice(0, limit).map((row) => {
    const metrics = isDict(row.metrics) ? row.metrics : {};
    return {
      postId: row.postId ?? null,
      account: (typeof row.accountId === 'string' && accounts.get(row.accountId)) || null,
      platform: row.platform || null,
      publishedAt: row.publishedAt ?? null,
      url: typeof row.url === 'string' && row.url ? row.url : null,
      likes: cell(metrics, 'likes'),
      comments: cell(metrics, 'comments'),
      shares: cell(metrics, 'shares'),
      impressions: cell(metrics, 'impressions'),
      reach: cell(metrics, 'reach'),
      saves: cell(metrics, 'saves'),
      clicks: cell(metrics, 'clicks'),
    };
  });

  // Per account: its measured readings in date order; the last is the count,
  // the change runs from the first.
  const readings = new Map<string, Row[]>();
  for (const r of followerRows) {
    if (typeof r.accountId !== 'string' || typeof r.followers !== 'number' || typeof r.date !== 'string') continue;
    readings.set(r.accountId, [...(readings.get(r.accountId) ?? []), r]);
  }
  const followers = [...readings.entries()]
    .map(([accountId, list]) => {
      const sorted = [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      return {
        accountId,
        account: (typeof last.accountName === 'string' && last.accountName) || accounts.get(accountId) || null,
        platform: (typeof last.platform === 'string' && last.platform) || null,
        followers: last.followers as number,
        change: sorted.length > 1 ? (last.followers as number) - (first.followers as number) : null,
        from: String(first.date),
        to: String(last.date),
      };
    })
    .sort((a, b) => String(a.platform).localeCompare(String(b.platform)) || String(a.account).localeCompare(String(b.account)));

  const window = (report.window ?? {}) as { from?: string; to?: string };
  return {
    format: 'table',
    window: { from: window.from ?? null, to: window.to ?? null },
    columns: SHEET_COLUMNS,
    rows,
    rowCount: rows.length,
    followerColumns: SHEET_FOLLOWER_COLUMNS,
    followers,
    note: SHEET_NOTE,
    ...(rows.length ? {} : { message: 'No published posts with metrics in this period.' }),
  };
}
