import type { ScheduledPost } from '@/types/database'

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

/** Held for approval (Agency): a send waiting for a person's yes. */
export function isAwaitingApproval(post: Pick<ScheduledPost, 'status'>): boolean {
  return post.status === 'pending_approval'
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
 * The calendar's grouping of a post's versions (the Posts list does the same
 * in `post-sections.ts`). The calendar groups within a day (or a time slot).
 * A fan-out puts N posts at one identical timestamp, so without this a day
 * cell shows four cards that differ only in a logo.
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

function time(value: Date | undefined): number {
  const ms = value?.getTime?.()
  return Number.isFinite(ms) ? (ms as number) : 0
}
