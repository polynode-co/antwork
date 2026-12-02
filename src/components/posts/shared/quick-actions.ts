import type { ScheduledPost } from '@/types/database'
import { getPostOverallStatus } from './table-utils'
import { readPublishOutcome } from '@/lib/posts/publish-outcome'
import type { FailureKind } from '@/lib/posts/failure-kind'
import { uploadLimitScheduleTime } from '@/lib/posts/youtube-upload-limit'
import { waitingUntil } from '@/lib/posts/our-side-failure'

/**
 * The quick actions on a Posts row: the common next steps, one click from the
 * list instead of from the post's own page. Pure, so which actions a status
 * offers is decided (and tested) in one place.
 *
 * A row that leads a post with several versions (one per network, sharing a
 * `campaignId`) acts on every version the action fits, the way the bulk bar
 * does; a version row acts on its own post.
 */

export type QuickActionKey =
  | 'view'
  | 'edit'
  | 'schedule'
  | 'unschedule'
  | 'publishNow'
  | 'retry'
  | 'duplicate'
  | 'delete'

/** The order they are drawn in, left to right and top to bottom. */
export const QUICK_ACTION_ORDER: readonly QuickActionKey[] = [
  'view',
  'edit',
  'schedule',
  'unschedule',
  'publishNow',
  'retry',
  'duplicate',
  'delete',
]

/**
 * What one post offers, by the status the list shows for it. Published: a copy
 * as a new draft, and its link when the network gave one. Failed: Retry in
 * place of Publish now, or Schedule when the platform asks to wait (a rate or
 * quota limit, `failureKind` `wait`), since sending again now fails the same
 * way. A status the app cannot place offers only the copy.
 */
export function postQuickActions(post: ScheduledPost, opts: { hasLink?: boolean } = {}): QuickActionKey[] {
  switch (getPostOverallStatus(post)) {
    case 'success':
      return opts.hasLink ? ['view', 'duplicate'] : ['duplicate']
    case 'failed':
      // Waiting for YouTube's daily upload reset: it goes out on its own, and
      // sending or scheduling it again only waits for the same reset (#3623).
      if (isWaiting(post)) return ['edit', 'duplicate', 'delete']
      // The platform refusing Antwork's access to the account (`failureKind`
      // `access`, #3707): a retry gets the same answer, so none is offered.
      const kind = failedKind(post)
      if (kind === 'access') return ['edit', 'duplicate', 'delete']
      return kind === 'wait' ? ['edit', 'schedule', 'duplicate', 'delete'] : ['edit', 'retry', 'duplicate', 'delete']
    case 'scheduled':
      return ['edit', 'unschedule', 'publishNow', 'duplicate', 'delete']
    case 'draft':
      return ['edit', 'schedule', 'publishNow', 'duplicate', 'delete']
    case 'pending_approval':
      return ['edit', 'duplicate', 'delete']
    // In the creator's TikTok app: nothing to send again or edit here.
    case 'waiting_in_app':
      return ['duplicate', 'delete']
    default:
      return ['duplicate']
  }
}

/** Stored failed, but waiting for YouTube's daily upload reset (`waitingUntil`), as the Status column reads it. */
function isWaiting(post: ScheduledPost): boolean {
  return waitingUntil(post as { status?: unknown; ourSideFailure?: unknown }) !== null
}

/** A failed post's `failureKind` (`wait` is a rate or quota limit), as the publish toast reads it. */
function failedKind(post: ScheduledPost): FailureKind | null {
  const outcome = readPublishOutcome(post as unknown as Record<string, unknown>)
  return outcome.state === 'failed' ? outcome.kind : null
}

/**
 * The time a draft proposes for itself, when it is still ahead: Schedule then
 * sends it at that time. For a failed post held by the YouTube channel's
 * upload limit, the earliest time the hold allows (`youtubeUploadLimitHold`).
 * Null sends Schedule to the composer's date picker.
 */
export function proposedTime(post: ScheduledPost, now: Date): Date | null {
  if (getPostOverallStatus(post) === 'failed') {
    const outcome = readPublishOutcome(post as unknown as Record<string, unknown>, now)
    return outcome.state === 'failed' && outcome.earliestAt ? uploadLimitScheduleTime(outcome.earliestAt) : null
  }
  if (getPostOverallStatus(post) !== 'draft') return null
  const at = post.scheduledFor instanceof Date ? post.scheduledFor : post.scheduledFor ? new Date(post.scheduledFor) : null
  if (!at || !Number.isFinite(at.getTime())) return null
  return at.getTime() > now.getTime() ? at : null
}

/**
 * A scheduled post whose time has come: its task is publishing it, or about to.
 * Publish now on the whole post leaves such a version alone rather than queue
 * it a second time.
 */
export function isGoingOut(post: ScheduledPost, now: Date): boolean {
  if (getPostOverallStatus(post) !== 'scheduled') return false
  const at = post.scheduledFor instanceof Date ? post.scheduledFor : post.scheduledFor ? new Date(post.scheduledFor) : null
  return !!at && Number.isFinite(at.getTime()) && at.getTime() <= now.getTime()
}

export interface QuickAction {
  key: QuickActionKey
  /** The posts it runs on. Edit, duplicate and view open one post (the lead): the composer brings its versions. */
  postIds: string[]
  /** Schedule only: `direct` keeps each draft's own future time, `composer` opens the date picker. */
  scheduleMode?: 'direct' | 'composer'
}

/**
 * The actions for a row: `posts` is the post alone, or a lead followed by its
 * other versions. Each action carries the posts it fits; one no post fits is
 * left out. A group has no single link, so View is a single post's only.
 */
export function rowQuickActions(
  posts: ScheduledPost[],
  now: Date,
  opts: { hasLink?: boolean } = {},
): QuickAction[] {
  if (posts.length === 0) return []
  const lead = posts[0]
  const single = posts.length === 1
  const offered = posts.map((p, i) => ({
    post: p,
    keys: postQuickActions(p, { hasLink: single && i === 0 && opts.hasLink }),
  }))

  const actions: QuickAction[] = []
  for (const key of QUICK_ACTION_ORDER) {
    const fits = offered.filter((o) => o.keys.includes(key)).map((o) => o.post)
    if (fits.length === 0) continue
    if (key === 'view' || key === 'edit' || key === 'duplicate') {
      // The composer opens a post with all its versions, so the lead stands in.
      actions.push({ key, postIds: [fits.includes(lead) ? lead.id : fits[0].id] })
    } else if (key === 'publishNow') {
      // Every version still to go out, as Publish now on the post's page sends
      // them; one already publishing is not queued again (the lead keeps its own).
      const sendable = fits.filter((p) => p === lead || !isGoingOut(p, now))
      if (sendable.length) actions.push({ key, postIds: sendable.map((p) => p.id) })
    } else if (key === 'schedule') {
      const direct = fits.every((p) => proposedTime(p, now) !== null)
      actions.push({ key, postIds: fits.map((p) => p.id), scheduleMode: direct ? 'direct' : 'composer' })
    } else {
      actions.push({ key, postIds: fits.map((p) => p.id) })
    }
  }
  return actions
}

/**
 * The row's "…" menu, by the status the row shows (the same one the quick
 * actions read), so its labels never contradict the Status column: a post
 * already scheduled offers Reschedule, not Schedule; a failure offers Retry,
 * not Post now; a published post is not edited.
 */
export interface RowMenu {
  schedule: 'schedule' | 'reschedule' | null
  postNow: boolean
  moveToDraft: boolean
  retry: boolean
  edit: boolean
}

export function rowMenu(post: ScheduledPost): RowMenu {
  const status = getPostOverallStatus(post)
  return {
    schedule: status === 'draft' ? 'schedule' : status === 'scheduled' ? 'reschedule' : null,
    postNow: status === 'draft' || status === 'scheduled',
    moveToDraft: status === 'scheduled',
    // A post waiting for YouTube's daily reset goes out on its own: no Retry.
    retry: status === 'failed' && !isWaiting(post),
    edit: status !== 'success' && post.status !== 'published',
  }
}
