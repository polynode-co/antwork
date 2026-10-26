import type { PerformanceRow, PlatformSummary } from './performance';
import { MIN_POSTS_FOR_BEST, type KpiTotals, type SlotHeatmap } from './analytics-summary';

/**
 * The statements the analytics page is allowed to make about a window.
 *
 * Every one is a comparison between two numbers the page already shows, and
 * every one has a floor: nothing is said on fewer than `MIN_POSTS_FOR_BEST`
 * posts, the same floor the heatmap uses for its best slot, because "LinkedIn
 * beats X" on one post each is a coin toss written up as advice. A window that
 * clears no floor produces no insights, and the panel says that instead.
 *
 * Pure, so the claims can be tested against the numbers they come from.
 */

export type Insight =
  | {
      kind: 'bestNetwork';
      platform: string;
      rate: number;
      posts: number;
      /** The next-best eligible platform, the one it is being compared with. */
      runnerUp: { platform: string; rate: number };
      /** Every eligible platform's rate, ascending, for the mini bars. */
      bars: number[];
    }
  | {
      kind: 'bestSlot';
      weekday: number;
      bandKey: string;
      rate: number;
      posts: number;
      overall: number;
      bars: number[];
    }
  | {
      kind: 'engagementTrend';
      /** Relative change, a 0-1 fraction: 0.28 is "+28%". */
      change: number;
      previous: number;
      current: number;
      bars: number[];
    }
  | {
      kind: 'topPost';
      rate: number;
      /** How many times the window's mean post rate. */
      multiple: number;
      overall: number;
      bars: number[];
    };

/** A move smaller than this is noise between two windows, not a trend. */
const MIN_TREND = 0.1;
/** A best post under 1.5× the average is not a standout worth naming. */
const MIN_TOP_MULTIPLE = 1.5;
/** The panel's height budget. */
const MAX_INSIGHTS = 3;

export function deriveInsights({
  platforms,
  rows,
  kpis,
  previous,
  heatmap,
}: {
  platforms: PlatformSummary[];
  rows: PerformanceRow[];
  kpis: KpiTotals;
  previous: KpiTotals | null;
  heatmap: SlotHeatmap;
}): Insight[] {
  const insights: Insight[] = [];

  // The slot and the top post are compared with the MEAN post rate, not the
  // headline rate. The heatmap's slot rate is a mean of post rates, and the
  // headline is total engagement over total views; comparing one with the
  // other would let one big post on a small platform manufacture a gap.
  const rated = rows.filter((r) => r.rate !== null);
  const meanRate = rated.length
    ? rated.reduce((sum, r) => sum + (r.rate as number), 0) / rated.length
    : null;

  // Which network earns the best rate, among those with enough posts to say.
  const eligible = platforms
    .filter((p) => p.rate !== null && p.postCount >= MIN_POSTS_FOR_BEST)
    .sort((a, b) => (b.rate as number) - (a.rate as number));
  if (eligible.length >= 2 && (eligible[0].rate as number) > (eligible[1].rate as number)) {
    insights.push({
      kind: 'bestNetwork',
      platform: eligible[0].platform,
      rate: eligible[0].rate as number,
      posts: eligible[0].postCount,
      runnerUp: { platform: eligible[1].platform, rate: eligible[1].rate as number },
      bars: eligible
        .slice(0, 3)
        .map((p) => p.rate as number)
        .reverse(),
    });
  }

  // The slot the heatmap already crowned. `best` is null below the floor.
  if (heatmap.best && heatmap.best.rate !== null && meanRate !== null && heatmap.best.rate > meanRate) {
    insights.push({
      kind: 'bestSlot',
      weekday: heatmap.best.weekday,
      bandKey: heatmap.best.bandKey,
      rate: heatmap.best.rate,
      posts: heatmap.best.posts,
      overall: meanRate,
      bars: [meanRate, heatmap.best.rate],
    });
  }

  // Engagement against the preceding window of equal length.
  if (
    previous &&
    previous.engagements !== null &&
    previous.engagements > 0 &&
    previous.posts >= MIN_POSTS_FOR_BEST &&
    kpis.engagements !== null &&
    kpis.posts >= MIN_POSTS_FOR_BEST
  ) {
    const change = (kpis.engagements - previous.engagements) / previous.engagements;
    if (Math.abs(change) >= MIN_TREND) {
      insights.push({
        kind: 'engagementTrend',
        change,
        previous: previous.engagements,
        current: kpis.engagements,
        bars: [previous.engagements, kpis.engagements],
      });
    }
  }

  // The window's best post against its average.
  if (rated.length >= MIN_POSTS_FOR_BEST && meanRate !== null && meanRate > 0) {
    const top = Math.max(...rated.map((r) => r.rate as number));
    const multiple = top / meanRate;
    if (multiple >= MIN_TOP_MULTIPLE) {
      insights.push({
        kind: 'topPost',
        rate: top,
        multiple,
        overall: meanRate,
        bars: [meanRate, top],
      });
    }
  }

  return insights.slice(0, MAX_INSIGHTS);
}
