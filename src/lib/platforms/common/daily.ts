/**
 * Shared plumbing for "views and engagement earned per day" read straight
 * from a platform's account-level insights. See `src/lib/metrics/platform-daily.ts`.
 */

export interface PlatformDaily {
  /** UTC calendar day → the platform's count for that day. */
  series: Map<string, number>;
  /**
   * UTC calendar day → likes + comments + shares (or the platform's nearest
   * equivalent) earned that day. Absent when the platform has no daily
   * engagement figure, or its read failed; the engagement chart then falls
   * back to the snapshot estimate for this account.
   */
  engagement?: Map<string, number>;
  /**
   * First day the platform could answer for. Most cap how far back they go
   * (Pinterest 90 days, LinkedIn pages 14 months), and the days before this
   * fall back to the snapshot estimate rather than reading as zero.
   */
  fromKey: string;
}

export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

/** The later of `fromKey` and `maxBackDays` before today (UTC). */
export function clampFrom(fromKey: string, maxBackDays: number): string {
  const floor = addDays(new Date().toISOString().split('T')[0], -maxBackDays);
  return fromKey > floor ? fromKey : floor;
}

/** Inclusive [from, to] split into runs of at most `size` days. */
export function dayChunks(fromKey: string, toKey: string, size: number): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let start = fromKey;
  while (start <= toKey && out.length < 100) {
    const end = addDays(start, size - 1);
    out.push([start, end < toKey ? end : toKey]);
    start = addDays(end, 1);
  }
  return out;
}

/**
 * The day a Meta `period=day` value belongs to.
 *
 * Meta stamps each value with the END of its day, in Pacific time
 * (`2026-10-05T07:00:00+0000` is the day of Oct 4). Booked on that calendar
 * date, so the bar sits on the same date Meta's own insights show, a few hours
 * off UTC.
 */
export function metaDayKey(endTime: string): string {
  return addDays(endTime.slice(0, 10), -1);
}
