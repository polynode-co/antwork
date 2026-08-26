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
 *   The bucket is a calendar month, never a day. The deleted engagement-trend
 *   chart applied a 7-day rolling AVERAGE to single-digit daily deltas and
 *   plotted `0.6` — four interactions divided by seven days. Posts are discrete
 *   and sparse, so a daily
 *   series is mostly structural zeros and smoothing it destroys the metric. A
 *   month holds enough posts to mean something and few enough buckets to read.
 *
 *   Everything is computed from `PerformanceRow[]` — the exact rows the cards
 *   summarise and the table lists. Deriving the trend from a second source is
 *   how the old page ended up with three clocks disagreeing on one screen; this
 *   way the chart cannot contradict the number above it, including when the
 *   row cap truncates the window, because then it truncates all three equally.
 *
 * The headline metric here is reach PER POST, not total reach. Total reach
 * rewards posting more, which is a volume change rather than a performance
 * change, and it is what hides the interesting case: a month that published
 * twice as often for the same total is doing worse, not holding steady.
 */

/** Below this, a bucket's aggregate rate is one or two posts wearing a trend's clothes. */
const MIN_POSTS_PER_BUCKET = 2;

/** Fewer buckets than this is a comparison, not a trend — the cards already do that. */
const MIN_BUCKETS = 3;

/** Fewer posts than this across the whole window and there is nothing to read. */
const MIN_POSTS = 4;

export interface TrendBucket {
  /** `YYYY-MM`. */
  key: string;
  /** First instant of the month, ISO — the x position. */
  start: string;
  postCount: number;
  reach: number | null;
  /** Mean reach of the posts that had a reading. Kept for the tooltip. */
  reachPerPost: number | null;
  /**
   * Median reach of the posts that had a reading — what the bars plot.
   *
   * The mean is unusable as a series here for the same reason the aggregate
   * rate is: one high-reach post against seven small ones pulls
   * its month's mean far up and every other month on the axis collapses to a
   * sliver. The outlier is not hidden by this, it moves to the scatter, which
   * is where a single post belongs.
   */
  medianReach: number | null;
  engagement: number | null;
  engagementPerPost: number | null;
  /**
   * Median of the individual posts' rates, not `engagement / reach`.
   *
   * The aggregate ratio is dominated by whichever post got the most reach. One
   * post with thousands of impressions at a low rate pulled a whole month from ~1.0% down to
   * 0.41% while the other seven posts that month were unremarkable. The median
   * describes the typical post, which is the thing the author controls.
   */
  medianRate: number | null;
  /** Aggregate `engagement / reach`, kept so a reader can see the divergence. */
  rate: number | null;
  /**
   * Share of the bucket's reach contributed by its single biggest post, 0-1.
   * Above ~0.5 the month is one post, and the chart says so rather than letting
   * the bar imply a good month.
   */
  topPostShare: number | null;
  /** Too few posts to draw a conclusion from. Rendered, but marked. */
  sparse: boolean;
}

export interface TrendPoint {
  postId: string;
  /** Epoch ms. */
  at: number;
  reach: number | null;
  engagement: number | null;
  rate: number | null;
}

export interface PlatformTrend {
  platform: string;
  reachBasis?: ReachBasis;
  buckets: TrendBucket[];
  /** One per post — the scatter. Only posts with a measured rate. */
  points: TrendPoint[];
  /** Whether a rate axis means anything here. False for Pinterest's 30-day window. */
  hasRate: boolean;
  /** Enough posts, spread over enough months, to show at all. */
  readable: boolean;
}

/**
 * Bucket the window's rows by platform and calendar month.
 *
 * Months with no posts are kept as empty buckets. Dropping them would compress
 * a three-month silence into a neighbouring bar and make an interrupted run
 * look continuous, which is the opposite of what someone asking "am I
 * improving" needs to see.
 */
export function buildTrends(
  rows: PerformanceRow[],
  platforms: PlatformSummary[],
  window: { from: string; to: string },
): PlatformTrend[] {
  const months = monthKeys(window.from, window.to);
  if (months.length < MIN_BUCKETS) return [];

  return platforms
    .map((summary) => {
      const platformRows = rows.filter((r) => r.platform === summary.platform);
      const hasRate = supportsRate(summary.reachBasis);

      const byMonth = new Map<string, PerformanceRow[]>();
      for (const row of platformRows) {
        if (!row.publishedAt) continue;
        const key = monthKey(new Date(row.publishedAt));
        byMonth.set(key, [...(byMonth.get(key) ?? []), row]);
      }

      const buckets = months.map((key) => bucketFor(key, byMonth.get(key) ?? []));

      const points: TrendPoint[] = platformRows
        .filter((r) => r.publishedAt && r.rate !== null)
        .map((r) => ({
          postId: r.postId,
          at: Date.parse(r.publishedAt as string),
          reach: isSummable(r.metrics.impressions) ? r.metrics.impressions.value : null,
          engagement: r.engagement,
          rate: r.rate,
        }))
        .sort((a, b) => a.at - b.at);

      const populated = buckets.filter((b) => b.postCount > 0).length;

      return {
        platform: summary.platform,
        reachBasis: summary.reachBasis,
        buckets,
        points,
        hasRate,
        readable: platformRows.length >= MIN_POSTS && populated >= MIN_BUCKETS,
      };
    })
    .filter((t) => t.readable);
}

function bucketFor(key: string, rows: PerformanceRow[]): TrendBucket {
  const start = `${key}-01T00:00:00.000Z`;

  if (rows.length === 0) {
    return {
      key,
      start,
      postCount: 0,
      reach: null,
      reachPerPost: null,
      medianReach: null,
      engagement: null,
      engagementPerPost: null,
      medianRate: null,
      rate: null,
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

  const rates = rows.map((r) => r.rate).filter((v): v is number => v !== null);

  return {
    key,
    start,
    postCount: rows.length,
    reach,
    // Divided by the posts that actually HAD a reach reading, not by every post
    // in the month. Using the full count would drag the average down in
    // proportion to how many posts we failed to measure, turning a data gap
    // into an apparent decline.
    reachPerPost: measuredReach.length ? round(reach! / measuredReach.length) : null,
    medianReach: median(measuredReach),
    engagement,
    engagementPerPost: engagement === null ? null : round(engagement / rows.length),
    medianRate: median(rates),
    rate: ratio(engagement, reach),
    topPostShare:
      reach && measuredReach.length ? round(Math.max(...measuredReach) / reach, 100) : null,
    sparse: rows.length < MIN_POSTS_PER_BUCKET,
  };
}

/**
 * Percentage change between two cohorts, or `null` when the comparison would
 * mislead.
 *
 * Suppressed under three posts a side. Two posts against one is noise wearing a
 * percentage sign, and a delta printed with a sign and a colour is read as a
 * verdict no matter how small the caption underneath it is.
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

/** Every `YYYY-MM` touched by the window, in order. */
function monthKeys(fromIso: string, toIso: string): string[] {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const keys: string[] = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (cursor <= to) {
    keys.push(monthKey(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return keys;
}

function monthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator == null || denominator == null || denominator === 0) return null;
  return round((numerator / denominator) * 100);
}

function round(n: number, factor = 10): number {
  return Math.round(n * factor) / factor;
}
