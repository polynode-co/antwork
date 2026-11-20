import type { ScheduledPost } from '@/types/database'
import { postPerformance } from '@/lib/home/insights'
import {
  PLATFORM_DATA,
  dailyHoursOf,
  hourlyDayCounts,
  type Platform as StudyPlatform,
} from '@/components/tools/best-time-to-post/platform-data'

/**
 * When an account's posts do best, by hour of day and by weekday.
 *
 * Each published post with a rate (engagements per 100 reached) is read as a
 * LIFT: its rate over the account's own median rate. Lift is what makes
 * accounts comparable: a big account's 2% and a small one's 9% both say "an
 * ordinary post" at 1.0.
 *
 * Hours and weekdays are scored separately: an account's posts cover a day x
 * hour grid far too thinly (168 cells) for the cells to mean anything. Each
 * hour (and each day) blends the account's own median lift with a PRIOR,
 * weighted by how many of the account's posts it has:
 *
 *   score = (n * yours + PRIOR_WEIGHT * prior) / (n + PRIOR_WEIGHT)
 *
 * so a new account reads the prior, and its own posts take over as they come.
 * The prior is the pooled Antwork benchmark where that cell has enough
 * distinct accounts (benchmark.ts), otherwise the published study the free
 * tool shows (platform-data.ts). Every hour and day says which it rests on,
 * so nothing claims a measurement it does not have.
 *
 * All times are in `timezone` (the workspace's, else the viewer's).
 */

export type BestTimeBasis = 'yours' | 'antwork' | 'common'

export interface ScoredSlot {
  /** 0-23 for hours, 0 (Monday) - 6 for days. */
  index: number
  /** Expected lift: 1.0 = an ordinary post for this account. */
  score: number
  basis: BestTimeBasis
  /** The account's own rated posts in this hour / on this day. */
  posts: number
}

export interface BestTimeWindow {
  day: number
  hour: number
  score: number
  basis: BestTimeBasis
}

export interface BestTimes {
  platform: string
  timezone: string
  /** Rated posts of this account the result uses. */
  basedOnPosts: number
  /** The strongest basis anything rests on, for the one-line label. */
  basis: BestTimeBasis
  hours: ScoredSlot[]
  days: ScoredSlot[]
  /** The best three day + hour windows, on three different days. */
  top: BestTimeWindow[]
}

/** Per-platform pooled lifts, keyed by hour ("0"-"23") and day ("0"-"6"). Only cells that cleared the account floor. */
export interface BenchmarkCells {
  hours: Record<string, { lift: number; accounts: number }>
  days: Record<string, { lift: number; accounts: number }>
}

export type Benchmark = Partial<Record<string, BenchmarkCells>>

/** Weight of the prior, in posts. Three of the account's own posts in an hour count as much as the prior. */
export const PRIOR_WEIGHT = 3
/** Own posts an hour or day needs before it is called "yours". */
const MIN_OWN = 2

const STUDY_PLATFORM: Record<string, StudyPlatform> = {
  x: 'twitter',
  instagram: 'instagram',
  tiktok: 'tiktok',
  linkedin: 'linkedin',
  facebook: 'facebook',
  youtube: 'youtube',
  pinterest: 'pinterest',
  threads: 'threads',
}

/**
 * The prior for a network no study covers (Slack, Discord, Telegram, Mastodon,
 * Bluesky, Google Business Profile). A flat prior ties all 24 hours, and a tie
 * sorts to midnight, so an account with no signal was offered 00:00-02:00.
 * Instead: the plain common times the composer has always fallen back on
 * (morning, lunch, early evening, as suggested-times.ts COMMON), working days
 * a touch above the weekend. Basis stays 'common', so nothing claims a
 * measurement.
 */
export const COMMON_HOURS = [9, 12, 18]
const COMMON_PRIOR: { hours: number[]; days: number[] } = {
  hours: Array.from({ length: 24 }, (_, h) => (COMMON_HOURS.includes(h) ? 1.1 : h >= 8 && h <= 20 ? 1 : 0.9)),
  days: Array.from({ length: 7 }, (_, d) => (d < 5 ? 1 : 0.95)),
}

const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }

/** Weekday (0 = Monday) and hour of an instant, in `timezone`. */
export function localSlot(at: Date, timezone: string): { day: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24
  return { day: WEEKDAY[weekday] ?? 0, hour }
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Each rated post's lift over its account's median rate, with where it fell. */
export function postLifts(
  posts: ScheduledPost[],
  timezone: string,
): Array<{ accountId: string; platform: string; day: number; hour: number; lift: number }> {
  const rated = postPerformance(posts).filter((p) => p.rate !== null)
  const byAccount = new Map<string, number[]>()
  for (const p of rated) {
    const key = p.post.accountId ?? ''
    byAccount.set(key, [...(byAccount.get(key) ?? []), p.rate as number])
  }
  const out: Array<{ accountId: string; platform: string; day: number; hour: number; lift: number }> = []
  for (const p of rated) {
    const base = median(byAccount.get(p.post.accountId ?? '') ?? [])
    if (!base || base <= 0) continue
    out.push({
      accountId: p.post.accountId ?? '',
      platform: p.post.platform ?? '',
      ...localSlot(p.at, timezone),
      lift: (p.rate as number) / base,
    })
  }
  return out
}

/** The study's windows as lifts around 1.0, so they blend with measured ones. */
function studyPrior(platform: string): { hours: number[]; days: number[] } {
  const study = STUDY_PLATFORM[platform]
  if (!study) return COMMON_PRIOR
  const normalise = (xs: number[]) => {
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length
    // Squeeze to 0.8-1.2: the study says WHERE, not how much better.
    return mean > 0 ? xs.map((x) => 1 + 0.2 * Math.max(-1, Math.min(1, (x - mean) / mean))) : xs.map(() => 1)
  }
  return {
    hours: normalise(hourlyDayCounts(study)),
    days: normalise(dailyHoursOf(PLATFORM_DATA[study].windows)),
  }
}

function blend(
  size: number,
  own: Map<number, number[]>,
  cells: Record<string, { lift: number }> | undefined,
  study: number[],
  totalOwn: number,
): ScoredSlot[] {
  // The study says WHERE, not for whom. As an account builds its own history,
  // an hour it never tried should stop outranking hours it measured as
  // ordinary just because a survey liked it: the study's pull fades with the
  // account's post count (full at 0 posts, an eighth of it at 20).
  const studyPull = PRIOR_WEIGHT / (PRIOR_WEIGHT + totalOwn)
  return Array.from({ length: size }, (_, index) => {
    const mine = own.get(index) ?? []
    const pooled = cells?.[String(index)]
    const prior = pooled ? pooled.lift : 1 + (study[index] - 1) * studyPull
    const priorBasis: BestTimeBasis = pooled ? 'antwork' : 'common'
    const n = mine.length
    const yours = median(mine)
    const score = yours === null ? prior : (n * yours + PRIOR_WEIGHT * prior) / (n + PRIOR_WEIGHT)
    return { index, score, basis: n >= MIN_OWN ? 'yours' : priorBasis, posts: n }
  })
}

/**
 * Best times for one account. `posts` may hold the whole workspace; only this
 * account's are used.
 */
export function bestTimesForAccount(
  posts: ScheduledPost[],
  account: { id: string; platform: string },
  timezone: string,
  benchmark?: Benchmark | null,
): BestTimes {
  const own = postLifts(posts.filter((p) => p.accountId === account.id), timezone)
  const byHour = new Map<number, number[]>()
  const byDay = new Map<number, number[]>()
  for (const p of own) {
    byHour.set(p.hour, [...(byHour.get(p.hour) ?? []), p.lift])
    byDay.set(p.day, [...(byDay.get(p.day) ?? []), p.lift])
  }
  const study = studyPrior(account.platform)
  const pooled = benchmark?.[account.platform]
  const hours = blend(24, byHour, pooled?.hours, study.hours, own.length)
  const days = blend(7, byDay, pooled?.days, study.days, own.length)

  const top: BestTimeWindow[] = []
  const byRank = (a: ScoredSlot, b: ScoredSlot) => rankValue(b, own.length) - rankValue(a, own.length)
  const bestHours = [...hours].sort(byRank)
  const bestDays = [...days].sort(byRank)
  for (const day of bestDays.slice(0, 3)) {
    // Each of the three best days gets its own best hour, skipping an hour
    // already used so the three windows are genuinely different.
    const hour = bestHours.find((h) => !top.some((w) => w.hour === h.index)) ?? bestHours[0]
    top.push({
      day: day.index,
      hour: hour.index,
      score: day.score * hour.score,
      // A window is only as measured as its weaker half.
      basis: rank(day.basis) <= rank(hour.basis) ? day.basis : hour.basis,
    })
  }

  const all = [...hours, ...days].map((s) => s.basis)
  return {
    platform: account.platform,
    timezone,
    basedOnPosts: own.length,
    basis: all.includes('yours') ? 'yours' : all.includes('antwork') ? 'antwork' : 'common',
    hours,
    days,
    top,
  }
}

/**
 * What slots are ranked by. Once an account has history, a slot it never
 * measured has to CLEARLY beat one it did (a 5% handicap), so a tie between
 * "your posts here were ordinary" and "a survey liked this hour" goes to what
 * was measured.
 */
export function rankValue(slot: ScoredSlot, basedOnPosts: number): number {
  return slot.basis !== 'yours' && basedOnPosts >= 10 ? slot.score - 0.05 : slot.score
}

function rank(basis: BestTimeBasis): number {
  return basis === 'yours' ? 2 : basis === 'antwork' ? 1 : 0
}
