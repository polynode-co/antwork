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
export type PostGroupKey = 'attention' | 'approval' | 'nextUp' | 'later' | 'drafts' | 'published'

/** Scheduled inside this many days is "next up"; beyond it is "later". */
export const NEXT_UP_DAYS = 14

export const GROUP_ORDER: readonly PostGroupKey[] = [
  'attention',
  'approval',
  'nextUp',
  'later',
  'drafts',
  'published',
] as const

export function groupKeyFor(post: ScheduledPost, now: Date): PostGroupKey {
  const status = getPostOverallStatus(post)
  // A status the app cannot place is something to look at, not a send on its way.
  if (status === 'failed' || status === 'unknown') return 'attention'
  // Held for someone's yes: nothing is queued until it comes, so it sits above
  // the posts that are.
  if (status === 'pending_approval') return 'approval'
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
  return group === 'nextUp' || group === 'attention' || group === 'approval'
}

/** Drafts have no scheduled date, so their date column reads "No date". */
export function hasDate(post: ScheduledPost): boolean {
  return getPostOverallStatus(post) !== 'draft'
}

/** Held for approval (Agency): a send waiting for a person's yes. */
export function isAwaitingApproval(post: Pick<ScheduledPost, 'status'>): boolean {
  return post.status === 'pending_approval'
}

/**
 * The posts the "To approve" queue holds, soonest first: the order a reviewer
 * works through them, because the earliest is the one that can miss its time.
 */
export function approvalQueue<T extends { post: ScheduledPost }>(rows: T[]): T[] {
  return rows
    .filter(r => isAwaitingApproval(r.post))
    .sort((a, b) => time(a.post.scheduledFor) - time(b.post.scheduledFor))
}

/**
 * One entry in the list: either a single post, or a whole fan-out.
 *
 * Sending to four accounts writes four independent post documents that share
 * a `campaignId`. Listing them flat is technically honest and practically
 * unreadable — four rows, same timestamp, same text, differing only in the
 * account mark. So the list groups them back into one entry that expands.
 *
 * A cluster of one is a plain post and renders exactly as it always did. That
 * includes a campaign whose siblings have since been deleted: what matters is
 * how many posts are actually here, not what they once belonged to.
 */
export interface PostCluster<T> {
  /** Stable across renders: the campaign, or the lone post's id. */
  key: string
  campaignId: string | null
  group: PostGroupKey
  /** Stands for the cluster when collapsed. */
  lead: T
  /** Lead first. Length 1 for a plain post. */
  rows: T[]
}

/**
 * The campaign rule, in one place.
 *
 * A post with no campaign is its own bucket. Keys are prefixed so a campaign
 * whose id happens to equal a post id cannot collide with it.
 */
function bucketByCampaign<T>(items: T[], postOf: (item: T) => ScheduledPost): Map<string, T[]> {
  const buckets = new Map<string, T[]>()
  for (const item of items) {
    const post = postOf(item)
    const key = post.campaignId ? `campaign:${post.campaignId}` : `post:${post.id}`
    const existing = buckets.get(key)
    if (existing) existing.push(item)
    else buckets.set(key, [item])
  }
  return buckets
}

/** One entry on the calendar: a post, or a whole fan-out sharing its slot. */
export interface CampaignEntry {
  key: string
  campaignId: string | null
  /** Stands for the entry when collapsed; the earliest-written member. */
  lead: ScheduledPost
  /** Lead first. Length 1 for a plain post. */
  posts: ScheduledPost[]
}

/**
 * The calendar's version of `clusterRows`.
 *
 * Same rule, different shape: the calendar holds bare posts rather than table
 * rows, and it groups within a day (or a time slot) rather than within a
 * lifecycle group. A fan-out puts N posts at one identical timestamp, so
 * without this a day cell shows four cards that differ only in a logo.
 *
 * Order is preserved: entries come back in the order their lead first appeared,
 * so a caller that sorted by time stays sorted by time.
 */
export function groupPostsByCampaign(posts: ScheduledPost[]): CampaignEntry[] {
  const buckets = bucketByCampaign(posts, p => p)
  const entries: CampaignEntry[] = []
  for (const [key, members] of buckets) {
    const ordered = [...members].sort((a, b) => time(a.createdAt) - time(b.createdAt))
    entries.push({
      key: ordered.length > 1 ? key : `post:${ordered[0].id}`,
      campaignId: ordered.length > 1 ? (ordered[0].campaignId ?? null) : null,
      lead: ordered[0],
      posts: ordered,
    })
  }
  return entries
}

/**
 * Group rows into clusters, order the clusters, and hand back the flat list
 * the page paginates.
 *
 * Clustering happens BEFORE pagination on purpose. Paginating rows and then
 * clustering would let a page boundary cut a campaign in half and render it
 * as two partial campaigns, one of which is missing the accounts that explain
 * it. Paginating clusters means a page holds N entries and a fan-out is one
 * of them.
 */
export function clusterRows<T extends { post: ScheduledPost }>(
  rows: T[],
  now: Date,
): Array<PostCluster<T>> {
  const buckets = bucketByCampaign(rows, r => r.post)

  const clusters: Array<PostCluster<T>> = []
  for (const [key, members] of buckets) {
    // Lead is the earliest-written member. Its text is the shared body a
    // fan-out was composed from, which is what the collapsed row should show.
    const ordered = [...members].sort((a, b) => time(a.post.createdAt) - time(b.post.createdAt))

    // The most urgent group any member is in. One failed post out of four is
    // the whole campaign's problem, and burying it under LATER because the
    // other three are fine is how it goes unnoticed.
    const group = ordered
      .map(r => groupKeyFor(r.post, now))
      .reduce((a, b) => (GROUP_ORDER.indexOf(a) <= GROUP_ORDER.indexOf(b) ? a : b))

    clusters.push({
      key: ordered.length > 1 ? key : `post:${ordered[0].post.id}`,
      campaignId: ordered.length > 1 ? (ordered[0].post.campaignId ?? null) : null,
      group,
      lead: ordered[0],
      rows: ordered,
    })
  }

  return clusters.sort((a, b) => {
    if (a.group !== b.group) return GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group)
    return withinGroup(a.group, a.lead.post, b.lead.post)
  })
}

function withinGroup(group: PostGroupKey, a: ScheduledPost, b: ScheduledPost): number {
  switch (group) {
    // Ahead of you: soonest first, because that is the one you act on next.
    case 'approval':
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
