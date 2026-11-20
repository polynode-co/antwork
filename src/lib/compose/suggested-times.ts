import type { ScheduledPost } from '@/types/database'
import { postPerformance } from '@/lib/home/insights'
import { rankValue, type BestTimes } from '@/lib/best-times/engine'

/**
 * Times to offer in the phone schedule sheet, best first.
 *
 * From the workspace's own published posts: engagement rate per hour of day
 * (the hour in the viewer's timezone), compared by median with the rest, the
 * same reading Home's "What's working" uses. An hour needs at least two rated
 * posts to speak, so one lucky post cannot make a recommendation.
 *
 * Where the posts cannot say anything yet, the gaps are filled with plain
 * common times and marked `basis: 'common'`, so the sheet never claims a
 * number it does not have.
 */
export interface SuggestedTime {
  /** "HH:mm", the format the compose page's `scheduledTime` uses. */
  time: string
  /** Your own posts; the pooled Antwork benchmark; or the published study / a plain common time. */
  basis: 'yours' | 'antwork' | 'common'
  /** How many times the usual rate, for `yours`. */
  lift?: number
}

const COMMON = ['09:30', '12:00', '18:00']
const MIN_PER_HOUR = 2
const MIN_LIFT = 1.1

export function suggestedTimes(posts: ScheduledPost[], limit = 3): SuggestedTime[] {
  const rated = postPerformance(posts).filter((p) => p.rate !== null) as Array<{ at: Date; rate: number }>
  const out: SuggestedTime[] = []
  if (rated.length >= MIN_PER_HOUR * 2) {
    const overall = median(rated.map((p) => p.rate))
    const byHour = new Map<number, number[]>()
    for (const p of rated) byHour.set(p.at.getHours(), [...(byHour.get(p.at.getHours()) ?? []), p.rate])
    if (overall && overall > 0) {
      const ranked = [...byHour.entries()]
        .filter(([, rates]) => rates.length >= MIN_PER_HOUR)
        .map(([hour, rates]) => ({ hour, lift: (median(rates) ?? 0) / overall }))
        .filter((h) => h.lift >= MIN_LIFT)
        .sort((a, b) => b.lift - a.lift)
      for (const { hour, lift } of ranked.slice(0, limit)) {
        out.push({ time: `${String(hour).padStart(2, '0')}:00`, basis: 'yours', lift })
      }
    }
  }
  for (const time of COMMON) {
    if (out.length >= limit) break
    if (!out.some((s) => s.time.slice(0, 2) === time.slice(0, 2))) out.push({ time, basis: 'common' })
  }
  return out
}

/**
 * The suggestions for one account from its best times (lib/best-times): the
 * best hours on the chosen date's weekday (tomorrow when none is chosen),
 * best first. Supersedes `suggestedTimes` wherever the account is known.
 */
export function suggestedTimesFromBest(best: BestTimes, date?: string, limit = 3): SuggestedTime[] {
  const day = weekdayOf(date || tomorrowISODate())
  const dayScore = best.days[day]?.score ?? 1
  const values = best.hours.map((h) => rankValue(h, best.basedOnPosts))
  // Nothing to tell the hours apart: a tie sorts to 00:00, so offer the plain
  // common times instead of midnight.
  if (values.length === 0 || values.every((v) => Math.abs(v - values[0]) < 1e-9)) {
    return COMMON.slice(0, limit).map((time) => ({ time, basis: 'common' as const }))
  }
  return [...best.hours]
    .sort((a, b) => rankValue(b, best.basedOnPosts) - rankValue(a, best.basedOnPosts))
    .slice(0, limit)
    .map((h) => {
      const lift = h.score * dayScore
      return {
        time: `${String(h.index).padStart(2, '0')}:00`,
        basis: h.basis,
        ...(h.basis !== 'common' && lift >= MIN_LIFT ? { lift } : {}),
      }
    })
    .sort((a, b) => a.time.localeCompare(b.time))
}

/** 0 = Monday, for a "YYYY-MM-DD" date. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(y, (m ?? 1) - 1, d ?? 1).getDay() + 6) % 7
}

/** "YYYY-MM-DD" for tomorrow, in the viewer's timezone (the format `scheduledDate` uses). */
export function tomorrowISODate(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
