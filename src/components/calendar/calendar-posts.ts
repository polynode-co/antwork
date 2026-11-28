import type { ScheduledPost } from '@/types/database'
import { getPostOverallStatus } from '@/components/posts/shared/table-utils'
import { onCalendar } from '@/lib/posts/draft-proposal'
import type { PostStatus } from '@/components/calendar/calendar-v3'

/**
 * What the calendar page holds, kept out of the page so it can be tested:
 * which posts it draws, the status each reads, and what a drop sends.
 */

/** The workspace's posts the calendar draws: drafts only with a tentative date. */
export function calendarPosts(posts: ScheduledPost[], workspaceId: string, now: Date = new Date()): ScheduledPost[] {
  return posts.filter((p) => p.workspaceId === workspaceId && onCalendar(p, now))
}

/** A post's overall status, mapped to the ones the calendar draws. */
export function calendarStatus(post: ScheduledPost): PostStatus {
  const overall = getPostOverallStatus(post)
  if (overall === 'success') return 'published'
  if (
    overall === 'failed' ||
    overall === 'pending_approval' ||
    overall === 'waiting_in_app' ||
    overall === 'unknown' ||
    overall === 'draft'
  ) return overall
  return 'scheduled'
}

/**
 * Most urgent first: a post with versions reports the first state any version
 * is in, so one failure out of four is what the entry shows. A version still a
 * draft outranks scheduled, so an entry never reads as on its way while part
 * of it is not.
 */
const CAMPAIGN_STATUS_ORDER: PostStatus[] = ['failed', 'unknown', 'pending_approval', 'waiting_in_app', 'draft', 'scheduled', 'published']

export function campaignStatusOf(statuses: PostStatus[]): PostStatus {
  return CAMPAIGN_STATUS_ORDER.find((candidate) => statuses.includes(candidate)) ?? 'scheduled'
}

/**
 * Where a drop on another day lands: the same wall-clock time on that day.
 * Changing the time itself happens in the post's editor.
 */
export function movedTo(post: Pick<ScheduledPost, 'scheduledFor'>, targetDay: Date): Date {
  const next = new Date(targetDay)
  next.setHours(post.scheduledFor.getHours(), post.scheduledFor.getMinutes(), 0, 0)
  return next
}

/**
 * The `/api/posts/update` body for a drop. Only the time and no `status`, so
 * a draft stays a draft (its date stays a proposal) and a scheduled post stays
 * scheduled: a drop never schedules a draft (`updatePost` commits only on a
 * status, or a new time for a post already scheduled).
 */
export function moveRequestBody(postId: string, at: Date, userId: string): { postId: string; scheduledFor: string; userId: string } {
  return { postId, scheduledFor: at.toISOString(), userId }
}
