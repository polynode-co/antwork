import type { ScheduledPost } from '@/types/database'
import { getPostOverallStatus } from './table-utils'

/**
 * The posts list is grouped, not sorted.
 *
 * The old table let you sort every column, which sounds like more control and
 * is less: sorting a mixed list of drafts, scheduled posts and published ones
 * by date interleaves three things you never want interleaved. A draft has no
 * date at all, so it sorted to one end regardless of what you asked for.
 *
 * These five groups are the order the list is *always* in. Within a group the
 * comparator is the only one that means anything for that group — soonest
 * first for work ahead of you, most recent first for work behind you.
 */
export type PostGroupKey = 'attention' | 'nextUp' | 'later' | 'drafts' | 'published'

/** Scheduled inside this many days is "next up"; beyond it is "later". */
export const NEXT_UP_DAYS = 14

export const GROUP_ORDER: readonly PostGroupKey[] = [
  'attention',
  'nextUp',
  'later',
  'drafts',
  'published',
] as const

export function groupKeyFor(post: ScheduledPost, now: Date): PostGroupKey {
  const status = getPostOverallStatus(post)
  if (status === 'failed') return 'attention'
  if (status === 'draft') return 'drafts'
  if (status === 'success') return 'published'

  // Scheduled. An overdue one — the time passed and it still has not gone out —
  // belongs at the top of NEXT UP rather than in LATER, which is where a plain
  // "days from now" test would put it once the number went negative.
  return daysUntil(post.scheduledFor, now) <= NEXT_UP_DAYS ? 'nextUp' : 'later'
}

/**
 * Whole days from `now` to `date`, counted between calendar days rather than
 * by elapsed hours: 11pm tonight and 1am tomorrow are "today" and "tomorrow",
 * not both "in 0 days".
 */
export function daysUntil(date: Date, now: Date): number {
  const a = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((a - b) / 86_400_000)
}

/** The relative line only appears where the reader is being asked to act. */
export function showsRelativeTime(group: PostGroupKey): boolean {
  return group === 'nextUp' || group === 'attention'
}

/** Drafts have no scheduled date, so their date column reads "No date". */
export function hasDate(post: ScheduledPost): boolean {
  return getPostOverallStatus(post) !== 'draft'
}

/**
 * Order rows into group order, and within each group by the comparator that
 * group deserves. Returns a new array; the caller paginates this and reads the
 * group of each row back with `groupKeyFor` to place the headers.
 */
export function orderRows<T extends { post: ScheduledPost }>(rows: T[], now: Date): T[] {
  return [...rows].sort((a, b) => {
    const ga = groupKeyFor(a.post, now)
    const gb = groupKeyFor(b.post, now)
    if (ga !== gb) return GROUP_ORDER.indexOf(ga) - GROUP_ORDER.indexOf(gb)
    return withinGroup(ga, a.post, b.post)
  })
}

function withinGroup(group: PostGroupKey, a: ScheduledPost, b: ScheduledPost): number {
  switch (group) {
    // Ahead of you: soonest first, because that is the one you act on next.
    case 'nextUp':
    case 'later':
      return time(a.scheduledFor) - time(b.scheduledFor)
    // Behind you: most recent first.
    case 'attention':
    case 'published':
      return time(b.scheduledFor) - time(a.scheduledFor)
    // Drafts have no date of their own, so the only ordering they carry is
    // when they were last touched.
    case 'drafts':
      return time(b.updatedAt ?? b.createdAt) - time(a.updatedAt ?? a.createdAt)
  }
}

function time(value: Date | undefined): number {
  const ms = value?.getTime?.()
  return Number.isFinite(ms) ? (ms as number) : 0
}
