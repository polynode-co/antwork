import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import { measured, neverFetched, type MetricCell } from '@/lib/metrics/metric-model';
import type { PerformanceRow, PlatformSummary } from '@/lib/metrics/performance';
import { autoGranularity, buildTrends, cohortDelta, directionFor, valueFor } from '@/lib/metrics/trend';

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

    // February and August hold posts, so nothing is trimmed at the edges.
    expect(trend.buckets.map((b) => b.key)).toEqual([
      '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
    expect(trend.buckets.find((b) => b.key === '2026-03')).toMatchObject({
      postCount: 0,
      medianReach: null,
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
    expect(feb.medianReach).toBe(1000);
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
    // The aggregate the median replaces: engagement/reach for the whole month.
    expect((mar.engagement as number) / (mar.reach as number)).toBeLessThan(0.006);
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

  it('exposes a half-open range per bucket so a post lands in exactly one', () => {
    const trend = trendFor([
      row('2026-02-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'a' }),
      row('2026-04-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'b' }),
      row('2026-06-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'c' }),
      row('2026-08-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'd' }),
    ]);

    const feb = trend.buckets.find((b) => b.key === '2026-02')!;
    const mar = trend.buckets.find((b) => b.key === '2026-03')!;
    expect(feb.end).toBe(mar.start);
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

describe('autoGranularity', () => {
  it('uses weeks on short spans and months beyond', () => {
    expect(autoGranularity('2026-08-01T00:00:00.000Z', '2026-08-30T00:00:00.000Z')).toBe('week');
    expect(autoGranularity('2026-02-01T00:00:00.000Z', '2026-08-30T00:00:00.000Z')).toBe('month');
  });

  it('never offers a daily bucket, whatever the span', () => {
    // The chart this replaced averaged single-digit daily deltas over 7 days and
    // plotted 0.6. A day bucket is not a granularity this module can produce.
    for (const days of [1, 3, 7, 14, 400]) {
      const to = new Date('2026-08-30T00:00:00.000Z');
      const from = new Date(to.getTime() - days * 864e5);
      expect(['week', 'month']).toContain(autoGranularity(from.toISOString(), to.toISOString()));
    }
  });
});

describe('weekly buckets', () => {
  it('buckets by Monday and keeps quiet weeks', () => {
    const rows = [
      // Mon 2026-08-03 week
      row('2026-08-05T00:00:00.000Z', { impressions: 100, likes: 1, id: 'w1a' }),
      row('2026-08-06T00:00:00.000Z', { impressions: 100, likes: 1, id: 'w1b' }),
      // skip a week
      row('2026-08-18T00:00:00.000Z', { impressions: 100, likes: 1, id: 'w3' }),
      row('2026-08-25T00:00:00.000Z', { impressions: 100, likes: 1, id: 'w4' }),
    ];
    const trend = buildTrends(
      rows,
      [LINKEDIN],
      { from: '2026-08-03T00:00:00.000Z', to: '2026-08-30T00:00:00.000Z' },
      'week',
    )[0];

    expect(trend.granularity).toBe('week');
    expect(trend.buckets.map((b) => b.key)).toEqual([
      '2026-08-03', '2026-08-10', '2026-08-17', '2026-08-24',
    ]);
    expect(trend.buckets[0].postCount).toBe(2);
    expect(trend.buckets[1].postCount).toBe(0);
  });
});

describe('directionFor', () => {
  const climbing = () => {
    const rows: ReturnType<typeof row>[] = [];
    // Four months, rate rising 0.5% -> 2%, three posts each.
    [['2026-02', 5], ['2026-04', 10], ['2026-06', 15], ['2026-08', 20]].forEach(([month, likes]) => {
      for (let i = 0; i < 3; i++) {
        rows.push(row(`${month}-0${i + 1}T00:00:00.000Z`, {
          impressions: 1000, likes: likes as number, id: `${month}-${i}`,
        }));
      }
    });
    return trendFor(rows);
  };

  it('calls a rising rate up, by halves rather than by end points', () => {
    const d = directionFor(climbing(), 'rate')!;
    expect(d.verdict).toBe('up');
    expect(d.changePct).toBeGreaterThan(50);
    expect(d.counts).toEqual({ earlier: 6, latest: 6 });
  });

  it('calls a small change flat rather than picking a direction', () => {
    const rows: ReturnType<typeof row>[] = [];
    [['2026-02', 10], ['2026-04', 10], ['2026-06', 10], ['2026-08', 10.5]].forEach(([month, likes]) => {
      for (let i = 0; i < 3; i++) {
        rows.push(row(`${month}-0${i + 1}T00:00:00.000Z`, {
          impressions: 1000, likes: Math.round(likes as number), id: `${month}-${i}`,
        }));
      }
    });
    expect(directionFor(trendFor(rows), 'rate')!.verdict).toBe('flat');
  });

  it('refuses a direction when either half rests on under three posts', () => {
    const rows = [
      row('2026-02-01T00:00:00.000Z', { impressions: 1000, likes: 5, id: '1' }),
      row('2026-02-02T00:00:00.000Z', { impressions: 1000, likes: 5, id: '2' }),
      row('2026-05-01T00:00:00.000Z', { impressions: 1000, likes: 5, id: '3' }),
      row('2026-08-01T00:00:00.000Z', { impressions: 1000, likes: 20, id: '4' }),
      row('2026-08-02T00:00:00.000Z', { impressions: 1000, likes: 20, id: '5' }),
    ];
    expect(directionFor(trendFor(rows), 'rate')).toBeNull();
  });
});

describe('valueFor', () => {
  it('plots per-post medians, never the totals that track volume', () => {
    const trend = trendFor([
      row('2026-02-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'a' }),
      row('2026-02-02T00:00:00.000Z', { impressions: 300, likes: 3, id: 'b' }),
      row('2026-04-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'c' }),
      row('2026-06-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'd' }),
      row('2026-08-01T00:00:00.000Z', { impressions: 100, likes: 1, id: 'e' }),
    ]);
    const feb = trend.buckets.find((b) => b.key === '2026-02')!;

    expect(feb.reach).toBe(400);
    expect(valueFor(feb, 'reach')).toBe(200);
    expect(valueFor(feb, 'posts')).toBe(2);
  });
});

describe('edge trimming', () => {
  it('drops empty buckets at the ends but keeps the silence in the middle', () => {
    // A window cut at "last N days" opens partway through a month, and that
    // stub is an artefact of the cut. A quiet month INSIDE the window is not.
    const trend = buildTrends(
      [
        row('2026-05-04T00:00:00.000Z', { impressions: 100, likes: 1, id: 'a' }),
        row('2026-05-06T00:00:00.000Z', { impressions: 100, likes: 1, id: 'b' }),
        // nothing in June
        row('2026-07-02T00:00:00.000Z', { impressions: 100, likes: 1, id: 'c' }),
        row('2026-07-09T00:00:00.000Z', { impressions: 100, likes: 1, id: 'd' }),
        row('2026-08-09T00:00:00.000Z', { impressions: 100, likes: 1, id: 'e' }),
        row('2026-08-19T00:00:00.000Z', { impressions: 100, likes: 1, id: 'f' }),
      ],
      [LINKEDIN],
      // Opens in April and closes in September; neither edge month has a post.
      { from: '2026-04-20T00:00:00.000Z', to: '2026-09-10T00:00:00.000Z' },
      'month',
    )[0];

    expect(trend.buckets.map((b) => b.key)).toEqual([
      '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
    // The June silence survives; the April and September stubs do not.
    expect(trend.buckets[1].postCount).toBe(0);
  });
});
