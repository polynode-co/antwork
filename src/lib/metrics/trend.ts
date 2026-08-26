import { ENGAGEMENT_FIELDS, isSummable, sumCells, supportsRate, type ReachBasis } from './metric-model';
import type { PerformanceRow, PlatformSummary } from './performance';

/**
 * Whether performance is moving, derived from the rows already on screen.
 *
 * The cards answer "how did this window do" and the table answers "which post
 * did what". Neither answers "am I getting better", which is the only question
 * that needs more than one window to answer.
 *
 * Two rules constrain the shape this can take, and both come from what went
 * wrong before:
 *
 *   The bucket is never a day. The deleted engagement-trend chart applied a
 *   7-day rolling AVERAGE to single-digit daily deltas and plotted `0.6` — four
 *   interactions over seven days. Posts are discrete and sparse, so a daily
 *   series is mostly structural zeros and smoothing it destroys the metric.
 *   `autoGranularity` picks the coarsest sensible bucket and the UI can only
 *   ever offer week or month.
 *
 *   Everything is computed from `PerformanceRow[]` — the exact rows the cards
 *   summarise and the table lists. Deriving the trend from a second source is
 *   how the old page ended up with three clocks disagreeing on one screen; this
 *   way the chart cannot contradict the number above it, including when the row
 *   cap truncates the window, because then it truncates all three equally.
 *
 * Reach and engagement are reported PER POST. Totals reward posting more, which
 * is a volume change rather than a performance change, and they hide the case
 * that matters: a month that published twice as often for the same total is
 * doing worse, not holding steady. The totals stay on the cards, where the post
 * count sits beside them.
 */

/** Fewer posts than this across the whole window and there is nothing to read. */
const MIN_POSTS = 4;

/** Fewer populated buckets than this is a comparison, not a trend. */
const MIN_BUCKETS = 3;

/** Below this a bucket's own rate is one or two posts wearing a trend's clothes. */
const MIN_POSTS_PER_BUCKET = 2;

/** Within this band either way, the honest verdict is "flat", not a direction. */
const FLAT_BAND_PCT = 10;

export type Granularity = 'week' | 'month';

/** The four things the chart can plot. Reach and engagement are per post. */
export type TrendMetric = 'posts' | 'reach' | 'engagement' | 'rate';

export interface TrendBucket {
  /** `YYYY-MM` for a month, the Monday's `YYYY-MM-DD` for a week. */
  key: string;
  /** First instant of the bucket, ISO — the x position. */
  start: string;
  /** First instant of the NEXT bucket, so a click can filter a half-open range. */
  end: string;
  postCount: number;
  /** Total reach. Shown in the tooltip; never plotted, because it tracks volume. */
  reach: number | null;
  /** Total engagement. Same reason. */
  engagement: number | null;
  /**
   * Median reach of the posts that had a reading — what the chart plots.
   *
   * The mean is unusable as a series for the same reason the aggregate rate is:
   * one high-reach post against seven small ones pulls its
   * bucket's mean far up and every other bucket on the axis collapses to a
   * sliver. The outlier is not hidden by this, it is named in the tooltip.
   */
  medianReach: number | null;
  /** Median engagement per post. */
  medianEngagement: number | null;
  /** Median of the individual posts' rates. Not `engagement / reach`. */
  medianRate: number | null;
  /**
   * Share of the bucket's reach contributed by its single biggest post, 0-1.
   * Above ~0.5 the bucket is one post, and the chart says so rather than
   * letting the bar imply a repeatable result.
   */
  topPostShare: number | null;
  /** Too few posts to draw a conclusion from. Plotted, but marked. */
  sparse: boolean;
}

export interface PlatformTrend {
  platform: string;
  reachBasis?: ReachBasis;
  granularity: Granularity;
  buckets: TrendBucket[];
  /** Whether a rate axis means anything here. False for Pinterest's 30-day window. */
  hasRate: boolean;
  /** Enough posts, spread over enough buckets, to show at all. */
  readable: boolean;
}

/**
 * The plain-language answer, which is the part that has to land at a glance.
 *
 * Computed by halves rather than first-bucket-against-last: a single quiet
 * bucket at either end would otherwise decide the verdict, and the ends are
 * exactly where a partial period sits.
 */
export interface Direction {
  verdict: 'up' | 'down' | 'flat';
  /** Percentage change, second half against first. */
  changePct: number;
  earlier: number;
  latest: number;
  /** Posts behind each half, so the UI can say how much it rests on. */
  counts: { earlier: number; latest: number };
}

/* -------------------------------------------------------------------------- */

/**
 * The coarsest bucket the span can support, and never a day.
 *
 * A week only earns its place on a short window. Beyond ~10 weeks the axis
 * turns into a picket fence of one- and two-post bars, which reads as noise
 * however honest each bar is.
 */
export function autoGranularity(fromIso: string, toIso: string): Granularity {
  const days = (Date.parse(toIso) - Date.parse(fromIso)) / 864e5;
  return days <= 70 ? 'week' : 'month';
}

/** The value the chart plots for a metric. `null` renders as a gap, never a 0. */
export function valueFor(bucket: TrendBucket, metric: TrendMetric): number | null {
  switch (metric) {
    case 'posts':
      return bucket.postCount;
    case 'reach':
      return bucket.medianReach;
    case 'engagement':
      return bucket.medianEngagement;
    case 'rate':
      return bucket.medianRate;
  }
}

/**
 * The metrics this platform can actually plot, in the order to offer them.
 *
 * A tab whose every bucket is `null` renders an empty chart, and an empty chart
 * reads as "no data in this period" when the truth is "this platform's API
 * never gives us that number". X on a basic token has no impressions, so it has
 * no rate; Pinterest is excluded from rate separately, because its denominator
 * shrinks as a pin ages and the rate would climb on its own.
 *
 * `posts` is always offered — it is a count of our own rows, so it can never be
 * unavailable.
 */
export function availableMetrics(trend: PlatformTrend): TrendMetric[] {
  const candidates: TrendMetric[] = trend.hasRate
    ? ['rate', 'reach', 'engagement', 'posts']
    : ['reach', 'engagement', 'posts'];

  return candidates.filter(
    (m) => m === 'posts' || trend.buckets.some((b) => valueFor(b, m) !== null),
  );
}

export function buildTrends(
  rows: PerformanceRow[],
  platforms: PlatformSummary[],
  window: { from: string; to: string },
  granularity: Granularity = autoGranularity(window.from, window.to),
): PlatformTrend[] {
  const slots = bucketSlots(window.from, window.to, granularity);
  if (slots.length < MIN_BUCKETS) return [];

  return platforms
    .map((summary) => {
      const platformRows = rows.filter((r) => r.platform === summary.platform);

      const byKey = new Map<string, PerformanceRow[]>();
      for (const row of platformRows) {
        if (!row.publishedAt) continue;
        const key = keyFor(new Date(row.publishedAt), granularity);
        byKey.set(key, [...(byKey.get(key) ?? []), row]);
      }

      const buckets = trimEdges(slots.map((slot) => bucketFor(slot, byKey.get(slot.key) ?? [])));
      const populated = buckets.filter((b) => b.postCount > 0).length;

      return {
        platform: summary.platform,
        reachBasis: summary.reachBasis,
        granularity,
        buckets,
        hasRate: supportsRate(summary.reachBasis),
        readable: platformRows.length >= MIN_POSTS && populated >= MIN_BUCKETS,
      };
    })
    .filter((t) => t.readable);
}

/**
 * Second half of the populated buckets against the first.
 *
 * Returns `null` rather than a small number when either half rests on fewer
 * than three posts. A signed percentage is read as a verdict no matter how
 * small the caption under it is, and two posts against one is noise wearing a
 * percentage sign.
 */
export function directionFor(trend: PlatformTrend, metric: TrendMetric): Direction | null {
  const populated = trend.buckets.filter((b) => b.postCount > 0);
  if (populated.length < MIN_BUCKETS) return null;

  const split = Math.floor(populated.length / 2);
  const first = populated.slice(0, split);
  const second = populated.slice(populated.length - split);

  const counts = {
    earlier: first.reduce((n, b) => n + b.postCount, 0),
    latest: second.reduce((n, b) => n + b.postCount, 0),
  };
  if (counts.earlier < 3 || counts.latest < 3) return null;

  const earlier = mean(first.map((b) => valueFor(b, metric)));
  const latest = mean(second.map((b) => valueFor(b, metric)));
  if (earlier === null || latest === null || earlier === 0) return null;

  const changePct = round(((latest - earlier) / earlier) * 100);

  return {
    verdict: Math.abs(changePct) < FLAT_BAND_PCT ? 'flat' : changePct > 0 ? 'up' : 'down',
    changePct,
    earlier: round(earlier),
    latest: round(latest),
    counts,
  };
}

/**
 * Percentage change between two cohorts, or `null` when it would mislead.
 * Suppressed under three posts a side, for the reason in `directionFor`.
 */
export function cohortDelta(
  current: number | null | undefined,
  previous: number | null | undefined,
  counts: { current: number; previous: number },
): number | null {
  if (counts.current < 3 || counts.previous < 3) return null;
  if (current == null || previous == null || previous === 0) return null;
  return round(((current - previous) / previous) * 100);
}

/* -------------------------------------------------------------------------- */

interface Slot {
  key: string;
  start: Date;
  end: Date;
}

function bucketFor(slot: Slot, rows: PerformanceRow[]): TrendBucket {
  const base = {
    key: slot.key,
    start: slot.start.toISOString(),
    end: slot.end.toISOString(),
  };

  if (rows.length === 0) {
    return {
      ...base,
      postCount: 0,
      reach: null,
      engagement: null,
      medianReach: null,
      medianEngagement: null,
      medianRate: null,
      topPostShare: null,
      sparse: true,
    };
  }

  const reachCells = rows.map((r) => r.metrics.impressions);
  const reach = sumCells(reachCells).total;
  const measuredReach = reachCells.filter(isSummable).map((c) => c.value);

  const engagement = sumCells(
    rows.flatMap((r) => ENGAGEMENT_FIELDS.map((f) => r.metrics[f])),
  ).total;

  return {
    ...base,
    postCount: rows.length,
    reach,
    engagement,
    medianReach: median(measuredReach),
    medianEngagement: median(
      rows.map((r) => r.engagement).filter((v): v is number => v !== null),
    ),
    medianRate: median(rows.map((r) => r.rate).filter((v): v is number => v !== null)),
    topPostShare:
      reach && measuredReach.length ? round(Math.max(...measuredReach) / reach, 100) : null,
    sparse: rows.length < MIN_POSTS_PER_BUCKET,
  };
}

/**
 * Every bucket the window touches, in order, including the empty ones.
 *
 * Dropping empty buckets would compress a three-month silence into a
 * neighbouring bar and make an interrupted run read as continuous, which is the
 * opposite of what someone asking "am I improving" needs to see.
 */
function bucketSlots(fromIso: string, toIso: string, granularity: Granularity): Slot[] {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const slots: Slot[] = [];

  const cursor =
    granularity === 'month'
      ? new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1))
      : startOfWeek(from);

  while (cursor <= to) {
    const start = new Date(cursor);
    if (granularity === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 7);
    slots.push({ key: keyFor(start, granularity), start, end: new Date(cursor) });
  }

  return slots;
}

/**
 * Drop empty buckets at the ENDS, keep every empty bucket between.
 *
 * The two cases look identical in the data and mean opposite things. A gap in
 * the middle is a real silence and has to stay visible: compressing it makes an
 * interrupted run read as continuous, which is the thing this chart most needs
 * to be honest about. A gap at the edge is an artefact of where the window was
 * cut — "last 90 days" from late August opens on three days of May — and
 * rendering it spends a quarter of the axis saying nothing.
 */
function trimEdges(buckets: TrendBucket[]): TrendBucket[] {
  let start = 0;
  let end = buckets.length - 1;
  while (start <= end && buckets[start].postCount === 0) start++;
  while (end >= start && buckets[end].postCount === 0) end--;
  return start > end ? [] : buckets.slice(start, end + 1);
}

function keyFor(d: Date, granularity: Granularity): string {
  if (granularity === 'month') {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return startOfWeek(d).toISOString().slice(0, 10);
}

/** Monday, in UTC. */
function startOfWeek(d: Date): Date {
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (out.getUTCDay() + 6) % 7;
  out.setUTCDate(out.getUTCDate() - dow);
  return out;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function mean(values: Array<number | null>): number | null {
  const real = values.filter((v): v is number => v !== null);
  return real.length ? real.reduce((a, b) => a + b, 0) / real.length : null;
}

function round(n: number, factor = 10): number {
  return Math.round(n * factor) / factor;
}
