import type { ScheduledPost } from '@/types/database'
import type { Pattern, Working } from '@/lib/home/insights'

/**
 * The 7-day strip on Home: today and the six days after it, each with what
 * goes out (or went out) that day, and for empty days a tip from what has
 * worked. Pure, built from posts the page already holds.
 *
 * What's working used to be its own panel. Its advice is only useful at the
 * moment of deciding what to post, so it now sits on the empty days: a
 * best-weekday pattern on that weekday's empty slot, and the strongest
 * format pattern on the first other empty day. At most two tips, so the
 * strip stays a calendar and does not become a list of advice.
 */

export interface WeekTip {
  pattern: Pattern
  /** "best day" for a weekday pattern, otherwise "what works". */
  type: 'bestDay' | 'works'
}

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

/** Kinds that read as advice for one post. Time bands are left to the weekday. */
const FORMAT_KINDS: ReadonlyArray<Pattern['kind']> = ['video', 'image', 'textOnly', 'short', 'long', 'number', 'question', 'noLink', 'link']

export function buildWeek(posts: ReadonlyArray<ScheduledPost>, working: Working, now = Date.now()): WeekDay[] {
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

  if (working.state !== 'patterns') return days
  const empty = days.filter((d) => d.posts.length === 0)
  const weekday = working.patterns.find((p) => p.kind === 'weekday')
  if (weekday) {
    const slot = empty.find((d) => d.date.getDay() === weekday.value)
    if (slot) slot.tip = { pattern: weekday, type: 'bestDay' }
  }
  const format = working.patterns
    .filter((p) => FORMAT_KINDS.includes(p.kind))
    .sort((a, b) => b.lift - a.lift)[0]
  if (format) {
    const slot = empty.find((d) => d.tip === null)
    if (slot) slot.tip = { pattern: format, type: 'works' }
  }
  return days
}
