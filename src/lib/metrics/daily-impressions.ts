import type { EngagementDay } from './engagement-series';

/**
 * Impressions EARNED on each UTC day, for the "Impressions by day" chart.
 *
 * The chart used to put each post's lifetime impressions on the day it was
 * published. A post that kept collecting impressions for a week showed up as
 * one bar on its publish day and nothing after, so on 2026-10-10 a LinkedIn
 * profile whose own analytics had a figure for every day of Oct 4-9
 * showed three bars on Oct 4, 7 and 9 instead.
 *
 * Two sources, and each day says which it came from:
 *
 *  - **platform** — the platform's own daily account figure, for LinkedIn
 *    (profiles and pages), Facebook Pages, Instagram (reach) and Pinterest
 *    (`platform-daily.ts`). Every post the account made, Antwork or not; the
 *    number each platform's own insights shows.
 *  - **estimated** — everything else, from the per-post snapshot series: the
 *    rise in a post's cumulative count between two readings. Older posts are
 *    read every few days, so one reading can carry several days
 *    (`spanDays`), and nothing past the 30-day refresh horizon is read at all.
 *
 * Days are UTC, as LinkedIn's are, so the bars line up with LinkedIn's chart.
 */
export interface ImpressionsDay {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  /** Impressions earned this day. Null when nothing was measured. */
  impressions: number | null;
  /** Where the number came from. Null when nothing was measured. */
  source: 'platform' | 'estimated' | 'mixed' | null;
  /** Platforms whose own daily figure is in `impressions`, e.g. ['linkedin']. */
  platforms: string[];
  /** Days the widest estimated reading covers; 1 or 0 for a clean day. */
  spanDays: number;
  /** Posts published this UTC day, in the analytics window's cohort. */
  published: number;
}

export function buildDailyImpressions(input: {
  /** Every UTC day in the window, in order. */
  days: string[];
  /** Empty when the snapshot read failed; the platform figures still plot. */
  engagementSeries: EngagementDay[];
  platformDaily: Array<{ platform: string; series: Map<string, number> }>;
  publishedAt: Array<string | null>;
}): ImpressionsDay[] {
  const published = new Map<string, number>();
  for (const at of input.publishedAt) {
    if (!at) continue;
    const key = new Date(at).toISOString().split('T')[0];
    published.set(key, (published.get(key) ?? 0) + 1);
  }

  const byDate = new Map(input.engagementSeries.map((day) => [day.date, day]));

  return input.days.map((date) => {
    let platform: number | null = null;
    const platforms = new Set<string>();
    for (const source of input.platformDaily) {
      const value = source.series.get(date);
      if (typeof value !== 'number') continue;
      platform = (platform ?? 0) + value;
      platforms.add(source.platform);
    }
    const day = byDate.get(date);
    const estimated = day?.estimatedReach ?? null;

    const impressions =
      platform === null && estimated === null ? null : (platform ?? 0) + (estimated ?? 0);
    const source: ImpressionsDay['source'] =
      platform !== null && estimated !== null
        ? 'mixed'
        : platform !== null
          ? 'platform'
          : estimated !== null
            ? 'estimated'
            : null;

    return {
      date,
      impressions,
      source,
      platforms: [...platforms].sort(),
      spanDays: estimated !== null ? (day?.estimatedSpanDays ?? 1) : 0,
      published: published.get(date) ?? 0,
    };
  });
}

/**
 * Engagement EARNED on each UTC day, for the "Engagement earned" chart.
 *
 * Same two sources as views. The platform's own daily figure for LinkedIn
 * (profiles and pages), Facebook Pages and Pinterest (saves); the snapshot
 * estimate for everything else, Instagram included, whose engagement exists
 * only as range totals.
 *
 * `posts`, `spanDays` and `degraded` describe the estimated part only: a
 * platform figure covers every post the account made and has no reading span.
 */
export interface EngagementChartDay {
  date: string;
  /** Engagement earned this day. Null when nothing was measured. */
  engagement: number | null;
  source: 'platform' | 'estimated' | 'mixed' | null;
  /** Platforms whose own daily figure is in `engagement`. */
  platforms: string[];
  /** Posts in the estimate that earned something this day. */
  posts: number;
  /** Days the widest estimated reading covers; 0 when nothing is estimated. */
  spanDays: number;
  /** A counter in the estimate failed to read this day. */
  degraded: boolean;
}

export function buildDailyEngagement(input: {
  days: string[];
  engagementSeries: EngagementDay[];
  platformDaily: Array<{ platform: string; engagement?: Map<string, number> }>;
}): EngagementChartDay[] {
  const byDate = new Map(input.engagementSeries.map((day) => [day.date, day]));

  return input.days.map((date) => {
    let platform: number | null = null;
    const platforms = new Set<string>();
    for (const source of input.platformDaily) {
      const value = source.engagement?.get(date);
      if (typeof value !== 'number') continue;
      platform = (platform ?? 0) + value;
      platforms.add(source.platform);
    }
    const day = byDate.get(date);
    const estimated = day?.estimatedEngagement ?? null;

    return {
      date,
      engagement: platform === null && estimated === null ? null : (platform ?? 0) + (estimated ?? 0),
      source:
        platform !== null && estimated !== null
          ? 'mixed'
          : platform !== null
            ? 'platform'
            : estimated !== null
              ? 'estimated'
              : null,
      platforms: [...platforms].sort(),
      posts: day?.estimatedPosts ?? 0,
      spanDays: estimated !== null ? (day?.estimatedEngagementSpanDays ?? 1) : 0,
      degraded: day?.estimatedDegraded ?? false,
    };
  });
}

/** Every UTC day from `from` to `to`, inclusive. */
export function utcDays(from: Date, to: Date): string[] {
  const out: string[] = [];
  const cursor = new Date(`${from.toISOString().split('T')[0]}T00:00:00Z`);
  const end = new Date(`${to.toISOString().split('T')[0]}T00:00:00Z`);
  // A malformed window would otherwise spin forever; the route caps it at 730.
  while (cursor <= end && out.length < 800) {
    out.push(cursor.toISOString().split('T')[0]);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}
