/**
 * One post's reach, earned per day of its life, from its snapshot rows.
 *
 * The same rules as `engagement-series.ts`, applied to a single post:
 *  - a day with no reading is `null`, never 0;
 *  - a delta spanning several days is booked on the day it was observed, with
 *    `spanDays`, not spread across days nobody measured;
 *  - the zero baseline applies only when the first reading is the publish day
 *    (`ageDays === 0`); a series that opens later has no known starting point;
 *  - a field carried forward from a failed read (`degradedFields`) or rebased
 *    (`rebasedFields`) has no delta.
 */

export interface ReachSnapshot {
  date: string;
  ageDays?: number;
  impressions?: number;
  reach?: number;
  reachBasis?: string;
  degradedFields?: string[] | null;
  rebasedFields?: string[] | null;
}

export interface ReachDay {
  /** Day of the post's life, 0 = publish day. */
  ageDay: number;
  /** Reach earned on this day. Null when nothing was observed. */
  value: number | null;
  /** How many days this observation covers; > 1 means the sampling skipped days. */
  spanDays: number;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function postReachByDay(rows: ReachSnapshot[], days = 7): ReachDay[] {
  const out: ReachDay[] = Array.from({ length: days }, (_, ageDay) => ({ ageDay, value: null, spanDays: 1 }));
  const readings = [...rows].filter((r) => r.date).sort((a, b) => a.date.localeCompare(b.date));
  if (!readings.length) return out;

  const field = (r: ReachSnapshot): number | null =>
    typeof r.impressions === 'number' ? r.impressions : typeof r.reach === 'number' ? r.reach : null;
  const skipped = (r: ReachSnapshot) =>
    new Set([...(r.degradedFields ?? []), ...(r.rebasedFields ?? [])]).has(typeof r.impressions === 'number' ? 'impressions' : 'reach');

  const startsAtPublish = readings[0].ageDays === 0;
  for (let i = startsAtPublish ? 0 : 1; i < readings.length; i++) {
    const today = readings[i];
    const age = today.ageDays;
    if (typeof age !== 'number' || age < 0 || age >= days) continue;
    if (skipped(today)) continue;
    const now = field(today);
    const before = i === 0 ? 0 : field(readings[i - 1]);
    if (now === null || before === null) continue;
    // Cumulative counters; a decrease is a failed read, not lost reach.
    out[age] = {
      ageDay: age,
      value: Math.max(0, now - before),
      spanDays: i === 0 ? 1 : Math.max(1, daysBetween(readings[i - 1].date, today.date)),
    };
  }
  return out;
}

/** Median of the peers' measured reach, or null when there are too few to call it usual. */
export function usualReach(peerValues: Array<number | null | undefined>, minPeers = 5): number | null {
  const values = peerValues.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
  if (values.length < minPeers) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}
