import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import { measured, neverFetched, type MetricCell } from '@/lib/metrics/metric-model';
import type { PerformanceRow, PlatformSummary } from '@/lib/metrics/performance';
import { buildTrends, cohortDelta } from '@/lib/metrics/trend';

/**
 * The trend view exists to answer "am I improving", and the chart it replaces
 * answered it wrongly in a specific, repeatable way: it averaged single-digit
 * daily deltas over a 7-day window and plotted `0.6`. These tests pin the two
 * decisions that stop that recurring — a calendar month is the smallest bucket,
 * and a bucket's headline rate is the MEDIAN post, not the aggregate ratio —
 * plus the divisor rule that keeps a data gap from reading as a decline.
 */

function cells(values: Partial<Record<CumulativeMetricField, number | null>>): Record<CumulativeMetricField, MetricCell> {
  const out = {} as Record<CumulativeMetricField, MetricCell>;
  for (const field of CUMULATIVE_METRIC_FIELDS) {
    const v = values[field];
    out[field] = v == null ? neverFetched() : measured(v, field === 'impressions' ? { basis: 'impressions' } : {});
  }
  return out;
}

function row(
  publishedAt: string,
  opts: { impressions?: number | null; likes?: number; platform?: string; id?: string } = {},
): PerformanceRow {
  const likes = opts.likes ?? 0;
  const metrics = cells({ impressions: opts.impressions, likes, comments: 0, shares: 0 });
  const reach = opts.impressions;
  return {
    postId: opts.id ?? `${publishedAt}-${likes}-${opts.impressions}`,
    platform: opts.platform ?? 'linkedin',
    text: '',
    publishedAt,
    metrics,
    engagement: likes,
    rate: reach ? Math.round((likes / reach) * 1000) / 10 : null,
    degraded: [],
  };
}

const LINKEDIN: PlatformSummary = {
  platform: 'linkedin',
  postCount: 0,
  reachBasis: 'impressions',
  totals: {},
  engagement: null,
  rate: null,
  skipped: 0,
  asOf: null,
};

const WINDOW = { from: '2026-02-01T00:00:00.000Z', to: '2026-08-31T23:59:59.000Z' };

function trendFor(rows: PerformanceRow[], summary: Partial<PlatformSummary> = {}) {
  return buildTrends(rows, [{ ...LINKEDIN, ...summary }], WINDOW)[0];
}

describe('buildTrends', () => {
  it('keeps months with no posts as empty buckets', () => {
    // A silence compressed into its neighbours makes an interrupted run read as
    // continuous, which is the opposite of what the question needs.
    const trend = trendFor([
      row('2026-02-10T00:00:00.000Z', { impressions: 100, likes: 1 }),
      row('2026-02-20T00:00:00.000Z', { impressions: 100, likes: 1 }),
      row('2026-05-10T00:00:00.000Z', { impressions: 100, likes: 2 }),
      row('2026-08-10T00:00:00.000Z', { impressions: 100, likes: 3 }),
    ]);

    expect(trend.buckets.map((b) => b.key)).toEqual([
      '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
    expect(trend.buckets.find((b) => b.key === '2026-03')).toMatchObject({
      postCount: 0,
      reachPerPost: null,
      medianRate: null,
    });
  });

  it('divides reach by the posts that had a reading, not by every post', () => {
    // Using the full post count turns a failed measurement into an apparent
    // drop in reach, which is exactly the kind of manufactured decline this
    // page was rebuilt to stop producing.
    const trend = trendFor([
      row('2026-02-05T00:00:00.000Z', { impressions: 1000, likes: 10 }),
      row('2026-02-06T00:00:00.000Z', { impressions: null, likes: 0, id: 'unmeasured' }),
      row('2026-04-05T00:00:00.000Z', { impressions: 500, likes: 5 }),
      row('2026-06-05T00:00:00.000Z', { impressions: 500, likes: 5 }),
    ]);

    const feb = trend.buckets.find((b) => b.key === '2026-02')!;
    expect(feb.postCount).toBe(2);
    expect(feb.reachPerPost).toBe(1000);
  });

  it('reports the median post rate, not the outlier-dominated aggregate', () => {
    // The shape: seven ordinary posts around 1%, plus one
    // high-reach post at a low rate. The aggregate ratio reads low and says
    // the month was bad; the median says the typical post was fine.
    const ordinary = Array.from({ length: 7 }, (_, i) =>
      row(`2026-03-0${i + 1}T00:00:00.000Z`, { impressions: 300, likes: 3, id: `ord-${i}` }),
    );
    const viral = row('2026-03-15T00:00:00.000Z', { impressions: 9873, likes: 30, id: 'viral' });

    const trend = trendFor([
      ...ordinary,
      viral,
      row('2026-05-01T00:00:00.000Z', { impressions: 300, likes: 3 }),
      row('2026-07-01T00:00:00.000Z', { impressions: 300, likes: 3 }),
    ]);

    const mar = trend.buckets.find((b) => b.key === '2026-03')!;
    expect(mar.medianRate).toBe(1);
    expect(mar.rate).toBeLessThan(0.6);
    expect(mar.topPostShare).toBeGreaterThan(0.8);
  });

  it('leaves topPostShare null when no post in the bucket had a reach reading', () => {
    const trend = trendFor([
      row('2026-02-01T00:00:00.000Z', { impressions: null, likes: 1, id: 'a' }),
      row('2026-04-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'b' }),
      row('2026-06-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'c' }),
      row('2026-08-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'd' }),
    ]);
    expect(trend.buckets.find((b) => b.key === '2026-02')!.topPostShare).toBeNull();
  });

  it('is unreadable below four posts or three populated months', () => {
    const threePosts = [
      row('2026-02-01T00:00:00.000Z', { impressions: 100, likes: 1, id: '1' }),
      row('2026-04-01T00:00:00.000Z', { impressions: 100, likes: 1, id: '2' }),
      row('2026-06-01T00:00:00.000Z', { impressions: 100, likes: 1, id: '3' }),
    ];
    expect(buildTrends(threePosts, [LINKEDIN], WINDOW)).toEqual([]);

    const oneMonth = Array.from({ length: 6 }, (_, i) =>
      row(`2026-02-0${i + 1}T00:00:00.000Z`, { impressions: 100, likes: 1, id: `m-${i}` }),
    );
    expect(buildTrends(oneMonth, [LINKEDIN], WINDOW)).toEqual([]);
  });

  it('returns nothing when the window spans fewer than three months', () => {
    const rows = Array.from({ length: 8 }, (_, i) =>
      row(`2026-08-0${i + 1}T00:00:00.000Z`, { impressions: 100, likes: 1, id: `s-${i}` }),
    );
    expect(
      buildTrends(rows, [LINKEDIN], { from: '2026-08-01T00:00:00.000Z', to: '2026-08-30T00:00:00.000Z' }),
    ).toEqual([]);
  });

  it('drops posts with no rate from the scatter and sorts what remains by date', () => {
    const trend = trendFor([
      row('2026-06-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'jun' }),
      row('2026-02-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'feb' }),
      row('2026-04-01T00:00:00.000Z', { impressions: null, likes: 1, id: 'no-rate' }),
      row('2026-08-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'aug' }),
    ]);

    expect(trend.points.map((p) => p.postId)).toEqual(['feb', 'jun', 'aug']);
  });

  it('offers no rate axis for a windowed denominator', () => {
    // Pinterest's number is reach over a rolling 30 days: it shrinks as a pin
    // ages while engagement only grows, so the rate climbs on its own.
    const rows = Array.from({ length: 6 }, (_, i) =>
      row(`2026-0${i + 2}-01T00:00:00.000Z`, { impressions: 100, likes: 1, platform: 'pinterest', id: `p-${i}` }),
    );
    const trend = buildTrends(rows, [{ ...LINKEDIN, platform: 'pinterest', reachBasis: 'reach_30d' }], WINDOW)[0];
    expect(trend.hasRate).toBe(false);
  });
});

describe('cohortDelta', () => {
  it('suppresses the comparison below three posts on either side', () => {
    expect(cohortDelta(100, 50, { current: 2, previous: 5 })).toBeNull();
    expect(cohortDelta(100, 50, { current: 5, previous: 2 })).toBeNull();
    expect(cohortDelta(100, 50, { current: 3, previous: 3 })).toBe(100);
  });

  it('refuses a percentage against nothing', () => {
    expect(cohortDelta(100, 0, { current: 5, previous: 5 })).toBeNull();
    expect(cohortDelta(100, null, { current: 5, previous: 5 })).toBeNull();
    expect(cohortDelta(null, 100, { current: 5, previous: 5 })).toBeNull();
  });

  it('signs a decline', () => {
    expect(cohortDelta(50, 100, { current: 4, previous: 4 })).toBe(-50);
  });
});
