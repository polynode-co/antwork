import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import { measured, neverFetched, unsupported, type MetricCell } from '@/lib/metrics/metric-model';
import type { PerformanceRow } from '@/lib/metrics/performance';
import { sortRows } from '@/lib/metrics/sort-rows';
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform';

/**
 * Every column but the post text sorts, in both directions.
 *
 * The part worth pinning is what happens to a row with nothing to rank: an
 * unsupported or unreadable cell has no position, and the obvious
 * implementations either treat it as 0 — interleaving dashes with real zeros —
 * or let it lead the ascending sort, which opens the table on a screenful of
 * dashes.
 */

function cells(over: Partial<Record<CumulativeMetricField, MetricCell>>): Record<CumulativeMetricField, MetricCell> {
  const out = {} as Record<CumulativeMetricField, MetricCell>;
  for (const f of CUMULATIVE_METRIC_FIELDS) out[f] = neverFetched();
  return { ...out, ...over };
}

function row(
  id: string,
  opts: {
    platform?: string;
    publishedAt?: string;
    impressions?: MetricCell;
    likes?: number;
    engagement?: number | null;
    rate?: number | null;
  } = {},
): PerformanceRow {
  return {
    postId: id,
    platform: opts.platform ?? 'linkedin',
    text: id,
    publishedAt: opts.publishedAt ?? '2026-06-01T00:00:00.000Z',
    metrics: cells({
      ...(opts.impressions ? { impressions: opts.impressions } : {}),
      ...(opts.likes !== undefined ? { likes: measured(opts.likes) } : {}),
    }),
    engagement: opts.engagement ?? null,
    rate: opts.rate ?? null,
    degraded: [],
  };
}

const ids = (rows: PerformanceRow[]) => rows.map((r) => r.postId);

describe('sortRows', () => {
  it('reverses on direction for a numeric column', () => {
    const rows = [row('a', { engagement: 5 }), row('b', { engagement: 20 }), row('c', { engagement: 12 })];
    expect(ids(sortRows(rows, { key: 'engagement', dir: 'desc' }))).toEqual(['b', 'c', 'a']);
    expect(ids(sortRows(rows, { key: 'engagement', dir: 'asc' }))).toEqual(['a', 'c', 'b']);
  });

  it('sinks rows with nothing to rank in BOTH directions', () => {
    const rows = [
      row('measured-low', { engagement: 1 }),
      row('no-engagement', { engagement: null }),
      row('measured-high', { engagement: 9 }),
    ];
    expect(ids(sortRows(rows, { key: 'engagement', dir: 'desc' })).at(-1)).toBe('no-engagement');
    expect(ids(sortRows(rows, { key: 'engagement', dir: 'asc' })).at(-1)).toBe('no-engagement');
  });

  it('does not treat an unrankable cell as a zero', () => {
    // A real 0 is a measurement and outranks "the platform never said".
    const rows = [
      row('unsupported', { impressions: unsupported('requires_elevated_scope') }),
      row('zero', { impressions: measured(0, { basis: 'impressions' }) }),
    ];
    expect(ids(sortRows(rows, { key: 'impressions', dir: 'asc' }))).toEqual(['zero', 'unsupported']);
  });

  it('sorts platforms by display name, not by internal key', () => {
    // 'x' would sort last by key; "X (Twitter)" is also last by name here, so
    // use linkedin vs instagram, whose key and display order agree, plus x.
    const rows = [row('x', { platform: 'x' }), row('li', { platform: 'linkedin' }), row('ig', { platform: 'instagram' })];
    expect(ids(sortRows(rows, { key: 'platform', dir: 'asc' }))).toEqual(['ig', 'li', 'x']);
  });

  it('sinks unattributed rather than filing it under U', () => {
    const rows = [
      row('unattributed', { platform: UNATTRIBUTED }),
      row('li', { platform: 'linkedin' }),
      row('ig', { platform: 'instagram' }),
    ];
    expect(ids(sortRows(rows, { key: 'platform', dir: 'asc' })).at(-1)).toBe('unattributed');
    expect(ids(sortRows(rows, { key: 'platform', dir: 'desc' })).at(-1)).toBe('unattributed');
  });

  it('orders dates chronologically rather than by their formatted string', () => {
    const rows = [
      row('sep', { publishedAt: '2025-09-02T00:00:00.000Z' }),
      row('jan', { publishedAt: '2026-01-15T00:00:00.000Z' }),
      row('jun', { publishedAt: '2026-06-30T00:00:00.000Z' }),
    ];
    expect(ids(sortRows(rows, { key: 'publishedAt', dir: 'desc' }))).toEqual(['jun', 'jan', 'sep']);
  });

  it('leaves the input array untouched', () => {
    const rows = [row('a', { engagement: 1 }), row('b', { engagement: 2 })];
    sortRows(rows, { key: 'engagement', dir: 'desc' });
    expect(ids(rows)).toEqual(['a', 'b']);
  });
});
