import { toast } from 'sonner'
import { reportClientFailure } from '@/lib/client-failure'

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
  // A minute past the earliest time, so it is never a hair inside the hold.
  const at = new Date(earliest.getTime() + 60_000)
  const time = at.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  const schedule = async () => {
    try {
      const token = await getToken()
      const results = await Promise.all(
        postIds.map((postId) =>
          fetch('/api/posts/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ postId, scheduledFor: at.toISOString(), status: 'scheduled', userId }),
          }).then(async (res) => {
            // error-reporting: log-only — a body that will not parse only loses the route's message.
            const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string }
            return { ok: res.ok && data.success !== false, error: data.error }
          }),
        ),
      )
      const refused = results.find((r) => !r.ok)
      if (refused) toast.error(refused.error || t('retryFailed'))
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
