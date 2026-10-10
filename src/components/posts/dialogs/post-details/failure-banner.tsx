'use client'

import { AlertTriangle, CalendarClock, Link2, Pencil, RotateCw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { FailureKind } from '@/lib/posts/failure-kind'

export const primaryButtonClass =
  'flex items-center gap-[7px] px-[15px] py-[9px] bg-flame border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50'
export const secondaryButtonClass =
  'flex items-center gap-[7px] px-[14px] py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12.5px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50'

/**
 * The failed state's headline: what went wrong in one sentence, and the one or
 * two things that fix it, right where the reader is looking.
 *
 * Which buttons appear follows the kind. Retry is never primary for a
 * reconnect or a rate limit, because sending again unchanged fails the same way.
 */
export function FailureBanner({
  kind,
  platformName,
  advice,
  canEdit,
  retrying,
  onRetry,
  onEdit,
  onReconnect,
}: {
  kind: FailureKind
  platformName: string
  advice: string | null
  canEdit: boolean
  retrying: boolean
  onRetry: () => void
  onEdit: () => void
  onReconnect: () => void
}) {
  const t = useTranslations('posts.details')

  // For `ours` our own sentence is the accurate one; the parser's advice for
  // an X 402 tells the user to contact support about something they cannot fix.
  const body = kind === 'ours' || !advice ? t(`failure.${kind}.body`, { platform: platformName }) : advice

  const retry = (
    <button key="retry" type="button" onClick={onRetry} disabled={retrying} className={kind === 'retry' || kind === 'ours' ? primaryButtonClass : secondaryButtonClass}>
      <RotateCw className={cn('w-[13px] h-[13px]', retrying && 'animate-spin')} />
      {retrying ? t('retrying') : t('retryNow')}
    </button>
  )
  const edit = canEdit ? (
    <button key="edit" type="button" onClick={onEdit} className={kind === 'fix' || kind === 'wait' ? primaryButtonClass : secondaryButtonClass}>
      {kind === 'wait' || kind === 'ours' ? <CalendarClock className="w-[13px] h-[13px]" /> : <Pencil className="w-[13px] h-[13px]" />}
      {kind === 'wait' || kind === 'ours' ? t('reschedule') : t('editPost')}
    </button>
  ) : null
  const reconnect = (
    <button key="reconnect" type="button" onClick={onReconnect} className={primaryButtonClass}>
      <Link2 className="w-[13px] h-[13px]" />
      {t('reconnect', { platform: platformName })}
    </button>
  )

  // Secondary first, primary last: the primary sits at the right edge.
  const actions =
    kind === 'reconnect' ? [edit, reconnect]
    : kind === 'fix' ? [retry, edit]
    : kind === 'wait' ? [retry, edit]
    : [edit, retry]

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4 sm:py-[18px] bg-[#FBEDEA] border-b-[1.5px] border-[#F0CFC9]">
      <span className="w-10 h-10 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-danger rounded-full">
        <AlertTriangle className="w-[18px] h-[18px] text-danger" />
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <p className="font-ibm-plex text-[18px] font-semibold leading-snug text-ink">
          {t(`failure.${kind}.title`, { platform: platformName })}
        </p>
        <p className="font-sans text-[13px] leading-[1.45] text-ink-soft">{body}</p>
      </div>
      <div className="flex shrink-0 flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 [&>button]:justify-center">{actions}</div>
    </div>
  )
}
