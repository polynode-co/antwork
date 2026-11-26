import { toast } from 'sonner'
import { reportClientFailure } from '@/lib/client-failure'
import { uploadLimitScheduleTime } from '@/lib/posts/youtube-upload-limit'
import { isPostLimitRefusal, offerPostLimitUpgrade } from './post-limit-offer'

type Translate = (key: string, values?: Record<string, string>) => string

/**
 * The earliest time to schedule a post for, from `/api/posts/retry`'s
 * `youtube_upload_limit` refusal (`youtubeUploadLimitHold`), or null for any
 * other answer. The channel hit YouTube's daily upload limit and a retry was
 * not sent; the time is 24 hours after that failure.
 */
export function uploadLimitEarliest(data: unknown): Date | null {
  if (!data || typeof data !== 'object') return null
  const body = data as { code?: unknown; earliestScheduledFor?: unknown }
  if (body.code !== 'youtube_upload_limit' || typeof body.earliestScheduledFor !== 'string') return null
  const at = new Date(body.earliestScheduledFor)
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * Schedule failed posts for `at`, through the same edit the composer saves
 * with. One result per post, in order; `error` is the route's message.
 */
export async function schedulePostsAt(opts: {
  postIds: string[]
  at: Date
  getToken: () => Promise<string>
  userId: string
}): Promise<Array<{ ok: boolean; error?: string; postLimit?: boolean }>> {
  const token = await opts.getToken()
  return Promise.all(
    opts.postIds.map((postId) =>
      fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postId, scheduledFor: opts.at.toISOString(), status: 'scheduled', userId: opts.userId }),
      }).then(async (res) => {
        // error-reporting: log-only — a body that will not parse only loses the route's message.
        const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string }
        const ok = res.ok && data.success !== false
        return { ok, error: data.error, ...(!ok && isPostLimitRefusal(data) ? { postLimit: true } : {}) }
      }),
    ),
  )
}

/** "Thu 26 Nov, 14:06": the time in a toast. */
export function uploadLimitTimeLabel(at: Date, locale: string): string {
  return at.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * The refusal's toast, with the one action that works: schedule the refused
 * posts for the earliest time, through the same edit the composer saves with.
 * `t` is the `posts.details` namespace.
 */
export function offerUploadLimitSchedule(opts: {
  postIds: string[]
  earliest: Date
  locale: string
  t: Translate
  getToken: () => Promise<string>
  userId: string
  onScheduled?: () => void | Promise<void>
}): void {
  const { postIds, earliest, locale, t, getToken, userId, onScheduled } = opts
  const at = uploadLimitScheduleTime(earliest)
  const time = uploadLimitTimeLabel(at, locale)

  const schedule = async () => {
    try {
      const results = await schedulePostsAt({ postIds, at, getToken, userId })
      const refused = results.find((r) => !r.ok)
      if (refused?.postLimit) offerPostLimitUpgrade({ message: refused.error || t('retryFailed'), label: t('postLimitUpgrade') })
      else if (refused) toast.error(refused.error || t('retryFailed'))
      if (results.some((r) => r.ok)) toast.success(t('uploadLimitScheduled', { time }))
      await onScheduled?.()
    } catch (error) {
      reportClientFailure(error, 'posts.upload_limit_schedule')
      toast.error(t('retryFailed'))
    }
  }

  toast.error(t('uploadLimitRefused', { time }), {
    duration: 20000,
    action: { label: t('uploadLimitSchedule', { time }), onClick: () => void schedule() },
  })
}
