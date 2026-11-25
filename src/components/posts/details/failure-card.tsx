'use client'

import { useState } from 'react'
import { CalendarClock, ChevronDown, Link2, Pencil, RotateCw, TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import type { FailureKind } from '@/lib/posts/failure-kind'

/**
 * The failed state's headline, Pencil `zRvFQ`: why it failed in one sentence,
 * the one or two things that fix it, and the platform's own answer folded
 * underneath.
 *
 * Which buttons appear follows the kind. Retry is never primary for a
 * reconnect, and a rate limit offers Reschedule in its place, because sending
 * again unchanged fails the same way.
 */
export function FailureCard({
  kind,
  platformName,
  advice,
  canEdit,
  retrying,
  onRetry,
  onEdit,
  onReschedule,
  onReconnect,
  technical,
}: {
  kind: FailureKind
  platformName: string
  advice: string | null
  canEdit: boolean
  retrying: boolean
  onRetry: () => void
  onEdit: () => void
  onReschedule: () => void
  onReconnect: () => void
  /** The platform's answer, line by line, for the folded technical details. */
  technical: string[]
}) {
  const t = useTranslations('posts.details')
  const [open, setOpen] = useState(true)

  // For `ours` our own sentence is the accurate one; the parser's advice for
  // an X 402 tells the user to contact support about something they cannot fix.
  const body = kind === 'ours' || !advice ? t(`failure.${kind}.body`, { platform: platformName }) : advice

  const primaryFor: Record<FailureKind, 'retry' | 'edit' | 'reschedule' | 'reconnect'> = {
    reconnect: 'reconnect',
    fix: 'edit',
    wait: 'reschedule',
    ours: 'retry',
    retry: 'retry',
  }
  const primary = primaryFor[kind]
  const cls = (action: typeof primary) => flatButtonClass(action === primary ? 'primary' : 'neutral')

  const reconnect = (
    <button key="reconnect" type="button" onClick={onReconnect} className={cls('reconnect')}>
      <Link2 className="w-3.5 h-3.5" />
      {t('reconnect', { platform: platformName })}
    </button>
  )
  const edit = canEdit ? (
    <button key="edit" type="button" onClick={onEdit} className={cls('edit')}>
      <Pencil className="w-3.5 h-3.5" />
      {t('editPost')}
    </button>
  ) : null
  const retry = (
    <button key="retry" type="button" onClick={onRetry} disabled={retrying} className={cls('retry')}>
      <RotateCw className={cn('w-3.5 h-3.5', retrying && 'animate-spin')} />
      {retrying ? t('retrying') : t('retryNow')}
    </button>
  )
  const reschedule = canEdit ? (
    <button key="reschedule" type="button" onClick={onReschedule} className={cls('reschedule')}>
      <CalendarClock className="w-3.5 h-3.5" />
      {t('reschedule')}
    </button>
  ) : null

  // The primary leads, as drawn. A `wait` offers no Retry: sending again now
  // fails the same way, and the YouTube channel's upload limit has the server
  // refuse it (`youtubeUploadLimitHold`). Only someone who cannot edit, and so
  // cannot reschedule, keeps it.
  const actions =
    kind === 'reconnect' ? [reconnect, edit, retry]
    : kind === 'wait' ? (canEdit ? [reschedule, edit] : [retry])
    : kind === 'fix' ? [edit, retry, reschedule]
    : [retry, edit, reschedule]

  return (
    <div className="flex flex-col bg-[#FBEDEA]/60 border border-[#F0CFC9] rounded-[6px] overflow-hidden">
      <div className="flex gap-3.5 px-4 sm:px-5 py-4 sm:py-[18px]">
        <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#FBEDEA] border border-[#F0CFC9] rounded-[6px]">
          <TriangleAlert className="w-4 h-4 text-danger" />
        </span>
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-danger">{t('failureLabel')}</span>
          <p className="font-ibm-plex font-light text-[22px] leading-[1.2] text-ink">
            {t(`failure.${kind}.title`, { platform: platformName })}
          </p>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">{body}</p>
          <div className="flex flex-wrap items-center gap-2 pt-1.5">{actions}</div>
        </div>
      </div>
      {technical.length > 0 && (
        <div className="flex flex-col border-t border-[#F0CFC9]">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex items-center gap-2 px-4 sm:px-5 py-2.5 text-left"
          >
            <ChevronDown className={cn('w-3.5 h-3.5 text-ink-muted transition-transform', !open && '-rotate-90')} />
            <span className="font-sans text-[12.5px] text-ink-soft">{t('technicalDetails')}</span>
          </button>
          {open && (
            <div className="flex flex-col gap-0.5 pl-10 sm:pl-[42px] pr-4 sm:pr-5 pb-3.5">
              {technical.map((line, i) => (
                <p key={i} className="font-mono text-[11px] leading-[1.6] text-ink-soft break-words">
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
