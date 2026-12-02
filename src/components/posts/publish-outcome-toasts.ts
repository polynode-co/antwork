'use client'

import { doc, onSnapshot } from 'firebase/firestore'
import { toast } from 'sonner'
import { db } from '@/lib/firebase'
import { readPublishOutcome, shortPlatformName, type PublishOutcome } from '@/lib/posts/publish-outcome'
import { reportHandledError } from '@/lib/error-reporting'
import { uploadLimitTimeLabel } from '@/components/posts/shared/upload-limit-offer'
import { uploadLimitScheduleTime } from '@/lib/posts/youtube-upload-limit'

/**
 * Follow freshly queued posts until the publish worker reports, and say so.
 *
 * One "Sending to ..." toast per action, replaced in place (same sonner id) by
 * the outcome: live with a link to the post, or the platform's refusal with the
 * one action that fixes it — the same `failureKind` the post details banner
 * uses. A campaign gets one summary plus a toast per failed account, since a
 * target fails alone.
 *
 * Lives outside React on purpose: the composer navigates away, or clears
 * itself, the moment the request returns, and the outcome lands seconds later.
 * The listeners are document reads the user already has (`posts` is readable
 * by workspace members), and each one stops at its outcome or after
 * `GIVE_UP_MS`, whichever is first.
 */
const GIVE_UP_MS = 3 * 60 * 1000

export interface PublishTarget {
  postId: string
  platform: string
  /** Handle or name of the account, for the description line. Empty is fine. */
  account: string
  /**
   * Where the post lives when the platform returns no permalink: TikTok only
   * shares a video id for public posts after review, so this is the creator's
   * profile. See `getPublishedLink`.
   */
  profileUrl?: string | null
}

type Translate = (key: string, values?: Record<string, string | number>) => string

export interface WatchOptions {
  t: Translate
  workspaceId: string
  navigate: (path: string) => void
  /** Re-queues a failed post. Resolves true when the server accepted it. */
  retry: (postId: string) => Promise<boolean>
  /**
   * Schedules a failed post for `at`, for a `wait` failure whose earliest time
   * is known. Resolves true when the server accepted it.
   */
  schedule: (postId: string, at: Date) => Promise<boolean>
  /** For the time in "Schedule for {time}". */
  locale: string
  /** Called once with the posts that went live, after their toast shows. */
  onLive?: (postIds: string[]) => void
  /**
   * Called once when following ends, however it ends (every outcome in, an
   * error, or giving up). The page reads its posts again here: it read them
   * right after the send, while they were still `scheduled`, and would keep
   * offering Publish now on a post that is out (#3613).
   */
  onSettled?: () => void
}

export function watchPublishOutcomes(targets: PublishTarget[], options: WatchOptions): void {
  if (targets.length === 0) return
  const { t } = options
  const groupId = `publish-${targets[0].postId}`
  const single = targets.length === 1
  const first = targets[0]
  const firstName = shortPlatformName(first.platform)

  if (single) {
    toast.loading(t('sending', { platform: firstName }), {
      id: groupId,
      description: first.account
        ? t('sendingDescription', { account: first.account, platform: firstName })
        : t('sendingDescriptionNoAccount', { platform: firstName }),
    })
  } else {
    toast.loading(t('sendingMany', { count: targets.length }), {
      id: groupId,
      description: t('sendingManyDescription'),
    })
  }

  const settled = new Map<string, PublishOutcome>()
  const stops: Array<() => void> = []
  let finished = false

  const finish = () => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    stops.forEach((stop) => stop())
    options.onSettled?.()
  }

  const onOutcome = (target: PublishTarget, outcome: PublishOutcome) => {
    if (finished || outcome.state === 'pending' || settled.has(target.postId)) return
    settled.set(target.postId, outcome)

    if (single) {
      showOutcome(target, outcome, groupId, options)
      finish()
      if (outcome.state === 'live') options.onLive?.([target.postId])
      return
    }

    if (outcome.state === 'failed' || outcome.state === 'waiting') showOutcome(target, outcome, `publish-${target.postId}`, options)
    if (settled.size < targets.length) return

    const live = [...settled.values()].filter((o) => o.state === 'live').length
    if (live === targets.length) {
      toast.success(t('liveMany', { count: live }), { id: groupId, description: null, duration: 8000 })
    } else if (live > 0) {
      toast.warning(t('liveSome', { count: live, total: targets.length }), {
        id: groupId,
        description: t('liveSomeDescription'),
        duration: 10000,
      })
    } else {
      // Every account has its own failure toast already; a summary saying
      // "0 of 3" on top of them adds nothing.
      toast.dismiss(groupId)
    }
    finish()
    const liveIds = [...settled].filter(([, o]) => o.state === 'live').map(([id]) => id)
    if (liveIds.length > 0) options.onLive?.(liveIds)
  }

  const giveUp = () => {
    if (finished) return
    toast.info(single ? t('stillSending', { platform: firstName }) : t('stillSendingMany'), {
      id: groupId,
      description: t('stillSendingDescription'),
      duration: 10000,
      action: { label: t('openPosts'), onClick: () => options.navigate(`/workspace/${options.workspaceId}/posts`) },
    })
    finish()
  }
  const timer = setTimeout(giveUp, GIVE_UP_MS)

  for (const target of targets) {
    const stop = onSnapshot(
      doc(db, 'posts', target.postId),
      (snap) => onOutcome(target, readPublishOutcome(snap.data() ?? {})),
      (error) => {
        // Reported: the post was accepted, so a listener that cannot read its
        // own document is our rules or our query, not the platform.
        reportHandledError(error, 'compose.publish_outcome_listener')
        if (!finished) giveUp()
      }
    )
    // A cached document can answer synchronously and finish before this line.
    if (finished) stop()
    else stops.push(stop)
  }

}

function showOutcome(target: PublishTarget, outcome: PublishOutcome, id: string, options: WatchOptions) {
  const { t, navigate, workspaceId } = options
  const platform = shortPlatformName(target.platform)

  if (outcome.state === 'live') {
    toast.success(t('live', { platform }), {
      id,
      description: target.account || null,
      duration: 8000,
      // No permalink is no "View post": that button used to open the posts
      // list, which reads as a broken link to the post.
      action: liveAction(outcome.url, target.profileUrl, t),
    })
    return
  }
  // Not a failure: YouTube's daily upload allowance for Antwork resets, or
  // LinkedIn's share limit holds it for one send a day later (#3628), and it
  // goes out on its own.
  if (outcome.state === 'waiting') {
    const time = outcome.until.toLocaleString(options.locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    const shareLimit = outcome.kind === 'linkedin_share_limit'
    toast.info(t(shareLimit ? 'waitingShareLimit' : 'waiting'), {
      id,
      description: t(shareLimit ? 'waitingShareLimitDescription' : 'waitingDescription', { time }),
      duration: 12000,
      action: { label: t('openPosts'), onClick: () => navigate(`/workspace/${workspaceId}/posts`) },
    })
    return
  }
  if (outcome.state !== 'failed') return

  const retry = async () => {
    const accepted = await options.retry(target.postId).catch((error: unknown) => {
      // error-reporting: log-only — the toast below says the retry failed and
      // points at Posts, where the same retry is one click
      console.warn('Retry from the publish toast failed:', error)
      return false
    })
    if (accepted) watchPublishOutcomes([target], options)
    else toast.error(t('retryFailed'), { id })
  }

  const action =
    outcome.kind === 'reconnect'
      ? { label: t('reconnect'), onClick: () => navigate(`/workspace/${workspaceId}/connections`) }
      : outcome.kind === 'fix'
        ? { label: t('editPost'), onClick: () => navigate(`/workspace/${workspaceId}/compose?postId=${target.postId}`) }
        : outcome.kind === 'ours' || outcome.kind === 'access'
          ? { label: t('openPosts'), onClick: () => navigate(`/workspace/${workspaceId}/posts`) }
          : outcome.kind === 'wait'
            ? waitAction(target, outcome.earliestAt, id, options)
            : { label: t('retry'), onClick: () => void retry() }

  toast.error(t('failed', { platform }), {
    id,
    // The parser's advice is the specific sentence when it recognised the
    // error; otherwise the kind's own line, which at least says what to do.
    description: outcome.advice ?? t(`failed_${outcome.kind}`, { platform }),
    duration: 20000,
    action,
  })
}

/**
 * A rate or quota limit: sending again now fails the same way, and for the
 * YouTube channel's upload limit the server refuses the retry outright
 * (`youtubeUploadLimitHold`), so Schedule takes Retry's place. With the
 * earliest time known it schedules for it in one click; otherwise it opens
 * the composer's date picker on the post.
 */
function waitAction(
  target: PublishTarget,
  earliestAt: Date | null,
  id: string,
  options: WatchOptions
): { label: string; onClick: () => void } {
  const { t, navigate, workspaceId } = options
  if (!earliestAt) {
    return {
      label: t('schedule'),
      onClick: () => navigate(`/workspace/${workspaceId}/compose?postId=${target.postId}&focus=schedule`),
    }
  }
  const at = uploadLimitScheduleTime(earliestAt)
  const time = uploadLimitTimeLabel(at, options.locale)
  const schedule = async () => {
    const accepted = await options.schedule(target.postId, at).catch((error: unknown) => {
      // error-reporting: log-only — the toast below says it was not scheduled
      // and points at Posts, where the same Schedule is one click
      console.warn('Schedule from the publish toast failed:', error)
      return false
    })
    if (accepted) toast.success(t('scheduledFor', { time }), { id, description: null, duration: 8000 })
    else toast.error(t('scheduleFailed'), { id, description: t('scheduleFailedDescription') })
  }
  return { label: t('scheduleFor', { time }), onClick: () => void schedule() }
}

const openExternal = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

export function liveAction(
  url: string | null,
  profileUrl: string | null | undefined,
  t: Translate
): { label: string; onClick: () => void } | undefined {
  if (url) return { label: t('viewPost'), onClick: () => openExternal(url) }
  if (profileUrl) return { label: t('viewProfile'), onClick: () => openExternal(profileUrl) }
  return undefined
}
