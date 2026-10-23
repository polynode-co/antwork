import type { buildWorkspacePerformance } from '@/lib/metrics/performance';
import { toTabular, type ColumnType, type Table } from '@/lib/metrics/engagement-history';

/**
 * MCP `get_performance`'s table, from `buildWorkspacePerformance`'s report:
 * one row per published post, a measured number or null in every cell, never
 * a substituted zero. A port of the shaping in the agent's `get_performance`
 * (`server.py`), kept to its exact output
 * (`test/fixtures/performance-table-contract.json`). Behind the internal
 * `performance-table` route (`PERFORMANCE_VIA_NEXT`).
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
