import { toast } from 'sonner'
import type { AwaitingSendNotice } from '@/components/workspace/compose/draft-saver'

type Translate = (key: string, values?: Record<string, string>) => string

/**
 * The toast for a held ChatGPT send that an image just added completed
 * (`awaitingSend` on a save's answer, `src/lib/posts/awaiting-media.ts`,
 * #3555): it went out, was scheduled or sent for approval, or why it did not.
 * `t` reads the `awaitingSend*` keys of the page's own toasts namespace.
 */
export function showAwaitingSendToast(notice: AwaitingSendNotice, t: Translate): void {
  if (notice.sent) {
    const key =
      notice.status === 'scheduled'
        ? 'awaitingSendScheduled'
        : notice.status === 'pending_approval'
          ? 'awaitingSendPendingApproval'
          : 'awaitingSendPublishing'
    toast.success(t(key))
    return
  }
  if (notice.reason === 'approval_expired') {
    toast.info(t('awaitingSendExpired'))
    return
  }
  const reason = typeof notice.refusal?.message === 'string' ? notice.refusal.message : notice.message
  toast.error(t('awaitingSendRefused', { reason }))
}
