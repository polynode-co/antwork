'use client'

import { useState } from 'react'
import { CalendarClock, ChevronDown, Hourglass, Link2, Pencil, RotateCw, TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import type { FailureKind } from '@/lib/posts/failure-kind'
import type { OurSideFailureKind } from '@/lib/posts/our-side-failure'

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
  waitingUntil,
  waitingKind,
  platformName,
  advice,
  canEdit,
  retrying,
  onRetry,
  onEdit,
  onReschedule,
  onReconnect,
  technical,
  helpHref,
}: {
  kind: FailureKind
  /**
   * When the post goes out, written for the reader, if it is not failed but
   * waiting for YouTube's daily upload reset (`waitingUntil`): it then reads
   * as waiting, with nothing to do and no Retry, which the reset makes moot.
   */
  waitingUntil?: string | null
  /**
   * What it waits on. `linkedin_share_limit` (#3628) reads as LinkedIn's one
   * send a day after its share limit, and keeps Reschedule: the owner may
   * pick their own time instead.
   */
  waitingKind?: OurSideFailureKind | null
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
  /** The troubleshooting section for this failure (`postFailureHelpPath`). */
  helpHref?: string | null
}) {
  const t = useTranslations('posts.details')
  const [open, setOpen] = useState(true)

  // The parser's advice is the specific sentence when it recognised the error:
  // our side has several causes, each with its own advice, and
  // `failure.ours.body` names none of them. An app-access
  // refusal always gets its own localized words, which say no retry helps (#3707).
  const body = kind === 'access' || !advice ? t(`failure.${kind}.body`, { platform: platformName }) : advice

  const primaryFor: Record<FailureKind, 'retry' | 'edit' | 'reschedule' | 'reconnect' | null> = {
    reconnect: 'reconnect',
    fix: 'edit',
    wait: 'reschedule',
    ours: 'retry',
    // Nothing the owner does here publishes it, so no button leads.
    access: null,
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
  // cannot reschedule, keeps it. An `access` refusal offers no Retry either:
  // the platform gives the same answer until Antwork's access is granted.
  const shareLimit = !!waitingUntil && waitingKind === 'linkedin_share_limit'
  const actions =
    shareLimit ? [reschedule, edit]
    : waitingUntil ? [edit]
    : kind === 'reconnect' ? [reconnect, edit, retry]
    : kind === 'wait' ? (canEdit ? [reschedule, edit] : [retry])
    : kind === 'fix' ? [edit, retry, reschedule]
    : kind === 'access' ? [reschedule, edit]
    : [retry, edit, reschedule]

  const waiting = !!waitingUntil
  return (
    <div className={cn('flex flex-col border rounded-[6px] overflow-hidden', waiting ? 'bg-band border-rule' : 'bg-[#FBEDEA]/60 border-[#F0CFC9]')}>
      <div className="flex gap-3.5 px-4 sm:px-5 py-4 sm:py-[18px]">
        <span className={cn('w-8 h-8 shrink-0 flex items-center justify-center border rounded-[6px]', waiting ? 'bg-white border-rule' : 'bg-[#FBEDEA] border-[#F0CFC9]')}>
          {waiting ? <Hourglass className="w-4 h-4 text-ink-soft" /> : <TriangleAlert className="w-4 h-4 text-danger" />}
        </span>
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <span className={cn('font-mono text-[10.5px] font-medium uppercase tracking-[0.12em]', waiting ? 'text-ink-soft' : 'text-danger')}>
            {waiting ? t('waiting.label') : t('failureLabel')}
          </span>
          <p className="font-ibm-plex font-light text-[22px] leading-[1.2] text-ink">
            {shareLimit ? t('waitingShareLimit.title') : waiting ? t('waiting.title') : t(`failure.${kind}.title`, { platform: platformName })}
          </p>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">
            {shareLimit ? t('waitingShareLimit.body', { time: waitingUntil }) : waiting ? t('waiting.body', { time: waitingUntil }) : body}
            {helpHref && (
              <>
                {' '}
                <Link href={helpHref as never} target="_blank" className="text-ink underline hover:no-underline" data-testid="failure-help-link">
                  {t('howToFix')}
                </Link>
              </>
            )}
          </p>
          {actions.some(Boolean) && <div className="flex flex-wrap items-center gap-2 pt-1.5">{actions}</div>}
        </div>
      </div>
      {technical.length > 0 && (
        <div className={cn('flex flex-col border-t', waiting ? 'border-rule' : 'border-[#F0CFC9]')}>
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
