/**
 * Times to offer on the post card, best first, then laid out as real slots.
 *
 * A port of `src/lib/compose/suggested-times.ts`, which the iframe cannot
 * import: same thresholds, same fallback, same honesty about which is which.
 * The web module reads ScheduledPost documents through `postPerformance`; the
 * card has no such list, so it takes the already-rated points instead and the
 * caller decides where they come from. Today nothing feeds it (no tool result
 * the card receives carries post history, and a new read just for this is not
 * worth it), so every suggestion is `basis: 'common'` and the card labels them
 * "Suggested times", never "your usual".
 */
export interface RatedPoint {
  /** When the post went out, in the viewer's timezone. */
  at: Date;
  /** Engagement rate in percent, or null when the platform cannot rate it. */
  rate: number | null;
}

export interface SuggestedTime {
  /** "HH:mm". */
  time: string;
  basis: "yours" | "common";
  /** How many times the usual rate, for `yours`. */
  lift?: number;
}

export interface SuggestedSlot extends SuggestedTime {
  /** The next occurrence of `time` far enough ahead to be schedulable. */
  at: Date;
}

const COMMON = ["09:30", "12:00", "18:00"];
const MIN_PER_HOUR = 2;
const MIN_LIFT = 1.1;

export function suggestedTimes(points: RatedPoint[], limit = 3): SuggestedTime[] {
  const rated = points.filter((p) => p.rate !== null && !Number.isNaN(p.at.getTime())) as Array<{
    at: Date;
    rate: number;
  }>;
  const out: SuggestedTime[] = [];
  if (rated.length >= MIN_PER_HOUR * 2) {
    const overall = median(rated.map((p) => p.rate));
    const byHour = new Map<number, number[]>();
    for (const p of rated) byHour.set(p.at.getHours(), [...(byHour.get(p.at.getHours()) ?? []), p.rate]);
    if (overall && overall > 0) {
      const ranked = [...byHour.entries()]
        .filter(([, rates]) => rates.length >= MIN_PER_HOUR)
        .map(([hour, rates]) => ({ hour, lift: (median(rates) ?? 0) / overall }))
        .filter((h) => h.lift >= MIN_LIFT)
        .sort((a, b) => b.lift - a.lift);
      for (const { hour, lift } of ranked.slice(0, limit)) {
        out.push({ time: `${String(hour).padStart(2, "0")}:00`, basis: "yours", lift });
      }
    }
  }
  for (const time of COMMON) {
    if (out.length >= limit) break;
    if (!out.some((s) => s.time.slice(0, 2) === time.slice(0, 2))) out.push({ time, basis: "common" });
  }
  return out;
}

/**
 * Each suggestion at its next occurrence at least `leadMinutes` from `now`
 * (today if there is still room, otherwise tomorrow), in time order, so the
 * chips read as a calendar rather than a ranking.
 */
export function upcomingSlots(times: SuggestedTime[], now: Date, leadMinutes = 30): SuggestedSlot[] {
  const earliest = now.getTime() + leadMinutes * 60_000;
  return times
    .map((t) => {
      const [h, m] = t.time.split(":").map(Number);
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
      if (at.getTime() < earliest) at.setDate(at.getDate() + 1);
      return { ...t, at };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
