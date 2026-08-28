import type { PerformanceRow, PlatformSummary } from './performance';
import type { ReachBasis } from './metric-model';

/**
 * Workspace-level summaries for the analytics header, the daily chart and the
 * posting-slot heatmap.
 *
 * Pure, and separate from `performance.ts`, which is server-side and reads
 * Firestore. Everything here is derived from rows the page already has, so the
 * cards, the chart and the table cannot disagree about the same window.
 */

export type Delta =
  | { kind: 'percent'; value: number }
  | { kind: 'points'; value: number }
  | { kind: 'absolute'; value: number };

export interface KpiTotals {
  impressions: number | null;
  engagements: number | null;
  /**
   * Engagement rate as a PERCENTAGE — 8.5 means 8.5%.
   *
   * Matching `PerformanceRow.rate`, which `performance.ts` already rounds to
   * one decimal of a percent. This returned a 0-1 fraction at first, so the
   * codebase carried two units under one name and three call sites multiplied
   * an already-percentage value by 100 again. Top posts rendered 850%.
   */
  rate: number | null;
  posts: number;
  /**
   * The distinct reach bases summed into `impressions`.
   *
   * MORE THAN ONE MEANS THE TOTAL MIXES UNITS. `ReachBasis` spans impressions,
   * views, reach and a 30-day reach window, so a two-platform workspace can be
   * adding LinkedIn impressions to TikTok views. The total is still shown — it
   * is the headline the page is built around — but the caveat travels with it
   * so nobody reads a shift in platform mix as a shift in audience.
   */
  bases: ReachBasis[];
  platforms: string[];
}

export function summariseKpis(platforms: PlatformSummary[]): KpiTotals {
  let impressions: number | null = null;
  let engagements: number | null = null;
  let posts = 0;
  const bases = new Set<ReachBasis>();

  for (const summary of platforms) {
    posts += summary.postCount;

    const reach = summary.totals.impressions ?? summary.totals.reach ?? null;
    if (reach !== null) {
      impressions = (impressions ?? 0) + reach;
      if (summary.reachBasis) bases.add(summary.reachBasis);
    }
    if (summary.engagement !== null) {
      engagements = (engagements ?? 0) + summary.engagement;
    }
  }

  return {
    impressions,
    engagements,
    // Guard the zero denominator explicitly: a workspace whose platforms all
    // report engagement but none report reach would otherwise produce Infinity.
    rate:
      impressions !== null && impressions > 0 && engagements !== null
        ? Math.round((engagements / impressions) * 1000) / 10
        : null,
    posts,
    bases: [...bases],
    platforms: platforms.map((p) => p.platform),
  };
}

/** Relative change, or null when the baseline cannot support one. */
function percentDelta(current: number | null, previous: number | null): Delta | null {
  if (current === null || previous === null || previous === 0) return null;
  return { kind: 'percent', value: (current - previous) / previous };
}

export interface KpiDeltas {
  impressions: Delta | null;
  engagements: Delta | null;
  rate: Delta | null;
  posts: Delta | null;
}

/**
 * Change against the preceding window of equal length.
 *
 * A rate moves in percentage POINTS, not percent: 6.4% down from 6.7% is
 * "-0.3pt", and calling it "-4.5%" invites reading it as a drop in engagement.
 * Post count moves in whole posts, because "+50%" on a base of two is noise.
 */
export function kpiDeltas(current: KpiTotals, previous: KpiTotals | null): KpiDeltas {
  if (!previous) {
    return { impressions: null, engagements: null, rate: null, posts: null };
  }
  return {
    impressions: percentDelta(current.impressions, previous.impressions),
    engagements: percentDelta(current.engagements, previous.engagements),
    // Both sides are already percentages, so the difference is already in
    // points. The `* 100` that used to be here was the fraction-era conversion.
    rate:
      current.rate !== null && previous.rate !== null
        ? { kind: 'points', value: current.rate - previous.rate }
        : null,
    posts: { kind: 'absolute', value: current.posts - previous.posts },
  };
}

export interface DayBucket {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
  impressions: number;
  posts: number;
}

function localDayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * One bucket per day in the window, including the days with nothing in them.
 *
 * The empty days are the point. The chart this replaces plotted a 7-day rolling
 * AVERAGE, which turned a sparse publishing history into a smooth line hovering
 * near zero; showing the gaps as gaps says "you did not post here", which is
 * the actionable reading.
 *
 * Impressions are attributed to the day a post was PUBLISHED, not the day they
 * accrued — the counters are lifetime totals and cannot be split across days.
 */
export function buildDailySeries(
  rows: PerformanceRow[],
  window: { from: string; to: string }
): DayBucket[] {
  const byDay = new Map<string, { impressions: number; posts: number }>();

  for (const row of rows) {
    if (!row.publishedAt) continue;
    const key = localDayKey(new Date(row.publishedAt));
    const bucket = byDay.get(key) ?? { impressions: 0, posts: 0 };
    bucket.posts += 1;
    const cell = row.metrics.impressions ?? row.metrics.reach;
    if (cell?.state === 'measured' && typeof cell.value === 'number') {
      bucket.impressions += cell.value;
    }
    byDay.set(key, bucket);
  }

  const out: DayBucket[] = [];
  const cursor = new Date(window.from);
  const end = new Date(window.to);
  // Normalised to local midnight so a window boundary mid-day does not emit a
  // partial extra bucket.
  cursor.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  // A malformed window would otherwise spin forever.
  let guard = 0;
  while (cursor <= end && guard < 400) {
    const key = localDayKey(cursor);
    const bucket = byDay.get(key);
    out.push({ date: key, impressions: bucket?.impressions ?? 0, posts: bucket?.posts ?? 0 });
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return out;
}

/**
 * Four-hour bands covering the whole clock.
 *
 * Uniform and complete on purpose. Bands drawn only across working hours would
 * silently drop every post published outside them, and a grid whose rows span
 * different numbers of hours makes one row look busier than another for a
 * reason that has nothing to do with the audience.
 */
export const TIME_BANDS = [
  { key: '00', startHour: 0, endHour: 4 },
  { key: '04', startHour: 4, endHour: 8 },
  { key: '08', startHour: 8, endHour: 12 },
  { key: '12', startHour: 12, endHour: 16 },
  { key: '16', startHour: 16, endHour: 20 },
  { key: '20', startHour: 20, endHour: 24 },
] as const;

/** Monday-first, matching the calendar and the design's M T W T F S S. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

interface HeatSlot {
  weekday: number;
  bandKey: string;
  /** Mean engagement rate of the posts in this slot, null when there are none. */
  rate: number | null;
  posts: number;
}

export interface SlotHeatmap {
  slots: HeatSlot[];
  /** Highest mean rate across populated slots, for scaling the colour ramp. */
  peak: number | null;
  /**
   * The slot worth acting on, or null.
   *
   * Requires `MIN_POSTS_FOR_BEST` posts. The grid has 42 slots, so a window
   * of a few posts leaves most of them empty — without the floor, one lucky
   * post becomes "your strongest slot" and the reader schedules against noise.
   */
  best: HeatSlot | null;
}

export const MIN_POSTS_FOR_BEST = 3;

export function buildSlotHeatmap(rows: PerformanceRow[]): SlotHeatmap {
  const totals = new Map<string, { sum: number; posts: number }>();
  const slotKey = (weekday: number, bandKey: string) => `${weekday}:${bandKey}`;

  for (const row of rows) {
    if (!row.publishedAt || row.rate === null) continue;
    const at = new Date(row.publishedAt);
    const band = TIME_BANDS.find((b) => at.getHours() >= b.startHour && at.getHours() < b.endHour);
    if (!band) continue;

    const key = slotKey(at.getDay(), band.key);
    const bucket = totals.get(key) ?? { sum: 0, posts: 0 };
    bucket.sum += row.rate;
    bucket.posts += 1;
    totals.set(key, bucket);
  }

  const slots: HeatSlot[] = [];
  for (const band of TIME_BANDS) {
    for (const weekday of WEEKDAYS) {
      const bucket = totals.get(slotKey(weekday, band.key));
      slots.push({
        weekday,
        bandKey: band.key,
        rate: bucket && bucket.posts > 0 ? bucket.sum / bucket.posts : null,
        posts: bucket?.posts ?? 0,
      });
    }
  }

  const populated = slots.filter((s) => s.rate !== null);
  const peak = populated.length ? Math.max(...populated.map((s) => s.rate as number)) : null;

  const eligible = slots.filter((s) => s.posts >= MIN_POSTS_FOR_BEST && s.rate !== null);
  const best = eligible.length
    ? eligible.reduce((a, b) => ((b.rate as number) > (a.rate as number) ? b : a))
    : null;

  return { slots, peak, best };
}

/** A rate for display. Takes a percentage, because everything here is one. */
export function formatRate(rate: number | null, digits = 1): string {
  if (rate === null) return '—';
  return `${rate.toFixed(digits)}%`;
}

/**
 * The posts that fall in one heatmap slot.
 *
 * Shares `TIME_BANDS` and `getDay()` with `buildSlotHeatmap` deliberately: if
 * the two disagreed about which band an hour belongs to, clicking a cell would
 * list posts from a different cell, and nothing would look wrong.
 */
export function rowsInSlot(
  rows: PerformanceRow[],
  slot: { weekday: number; bandKey: string }
): PerformanceRow[] {
  const band = TIME_BANDS.find((b) => b.key === slot.bandKey);
  if (!band) return [];

  return rows.filter((row) => {
    if (!row.publishedAt) return false;
    const at = new Date(row.publishedAt);
    return (
      at.getDay() === slot.weekday &&
      at.getHours() >= band.startHour &&
      at.getHours() < band.endHour
    );
  });
}
