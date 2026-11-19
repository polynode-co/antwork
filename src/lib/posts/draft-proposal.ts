/**
 * What a draft's `scheduledFor` actually means.
 *
 * A draft is never scheduled, but it can carry a date: the web app stamps
 * `scheduledFor` with the creation instant by default, and the MCP
 * `create_post` tool pre-fills it with a time the model PROPOSED. Neither
 * queues anything; only `schedule_post` does. On 2026-09-25 a user left a
 * LinkedIn draft with a proposed 01:00 believing it was booked, and the time
 * passed with nothing sent.
 *
 * So a draft's date is shown as a proposal, never as "Scheduled", and only
 * when it is one: a date within a minute of creation is the default stamp,
 * not something anybody chose.
 */
export type DraftProposal = 'none' | 'proposed' | 'passed'

const DEFAULT_STAMP_TOLERANCE_MS = 60_000

export function draftProposal(
  post: { status: string; scheduledFor?: Date | null; createdAt?: Date | null },
  now: Date = new Date()
): DraftProposal {
  if (post.status !== 'draft') return 'none'
  const at = post.scheduledFor
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) return 'none'
  const created = post.createdAt
  if (
    created instanceof Date &&
    !Number.isNaN(created.getTime()) &&
    Math.abs(at.getTime() - created.getTime()) <= DEFAULT_STAMP_TOLERANCE_MS
  ) {
    return 'none'
  }
  return at.getTime() < now.getTime() ? 'passed' : 'proposed'
}

/**
 * Whether a post has a place on a calendar (the web calendar and MCP
 * `list_posts(group_by_day=true)`): every post that is not a draft, and a
 * draft only with a date somebody chose. A draft whose date is the creation
 * stamp, or that has none, stays off: the calendar never guesses one.
 */
export function onCalendar(
  post: { status: string; scheduledFor?: Date | null; createdAt?: Date | null },
  now: Date = new Date()
): boolean {
  return post.status !== 'draft' || draftProposal(post, now) !== 'none'
}
