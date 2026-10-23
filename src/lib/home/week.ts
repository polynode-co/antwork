import type { ScheduledPost } from '@/types/database'
import type { Finding, FormatFinding } from '@/lib/metrics/analytics-overview'

/**
 * The 7-day strip on Home: today and the six days after it, each with what
 * goes out (or went out) that day, and for empty days a tip from what has
 * worked. Pure, built from posts the page already holds.
 *
 * The tips are two of "Do more of this" (`workspaceFindings`), the same
 * findings the panel under the strip lists, placed where they are acted on:
 * the best slot on that weekday's empty day, and the format finding on the
 * first other empty day. At most two, so the strip stays a calendar. They
 * came from a second engine (`findPatterns`) until 2026-10-23, which could
 * call a different day "best" than the panel did.
 */

export type WeekTip =
  | { type: 'bestDay'; weekday: number; bandKey: string; rate: number }
  | { type: 'works'; finding: FormatFinding }

export interface WeekDay {
  date: Date
  isToday: boolean
  posts: ScheduledPost[]
  tip: WeekTip | null
}

const DAY = 86_400_000

function startOfDay(t: number): Date {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d
}

/** When a post goes or went out: its publish time if it has one, else its slot. */
function outAt(p: ScheduledPost): number {
  const at = p.status === 'published' && p.publishedAt ? p.publishedAt : p.scheduledFor
  return at ? new Date(at).getTime() : NaN
}

export function buildWeek(posts: ReadonlyArray<ScheduledPost>, findings: ReadonlyArray<Finding>, now = Date.now()): WeekDay[] {
  const first = startOfDay(now).getTime()
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(first + i * DAY + 12 * 3_600_000)
    date.setHours(0, 0, 0, 0)
    return { date, isToday: i === 0, posts: [], tip: null }
  })

  for (const p of posts) {
    if (p.deletedAt || (p.status !== 'scheduled' && p.status !== 'published')) continue
    const t = outAt(p)
    if (!Number.isFinite(t)) continue
    const day = days.find((d, i) => {
      const next = i < 6 ? days[i + 1].date.getTime() : d.date.getTime() + DAY
      return t >= d.date.getTime() && t < next
    })
    if (day) day.posts.push(p)
  }
  for (const d of days) d.posts.sort((a, b) => outAt(a) - outAt(b))

  const empty = days.filter((d) => d.posts.length === 0)
  const slot = findings.flatMap((f) => (f.kind === 'insight' && f.insight.kind === 'bestSlot' ? [f.insight] : []))[0]
  if (slot) {
    const day = empty.find((d) => d.date.getDay() === slot.weekday)
    if (day) day.tip = { type: 'bestDay', weekday: slot.weekday, bandKey: slot.bandKey, rate: slot.rate }
  }
  const format = findings.flatMap((f) => (f.kind === 'format' ? [f.finding] : []))[0]
  if (format) {
    const day = empty.find((d) => d.tip === null)
    if (day) day.tip = { type: 'works', finding: format }
  }
  return days
}
