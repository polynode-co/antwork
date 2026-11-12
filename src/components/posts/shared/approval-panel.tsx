'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { Check, MessageSquareText, Send, X } from 'lucide-react'
import type { ScheduledPost } from '@/types/database'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { DateTimePicker } from '@/components/workspace/compose/date-time-picker'
import {
  approvalDate,
  approvalOf,
  intentHasPassed,
  sendDecision,
  type Decision,
  type DecisionResult,
} from './approval'

/**
 * Approve or ask for changes on a post held for approval (Agency), from the
 * posts list and the post details. No modal: the note and the "time has
 * passed" choice open inline under the post, where the reviewer already is.
 */

export type ApprovalPanelMode = 'changes' | 'time'

/** What a decision reads off a post: the posts list's and the all-clients queue's rows both carry it. */
export type ReviewablePost = Pick<ScheduledPost, 'id' | 'status' | 'approval'>

/** One clock-readable "Fri 23 Oct, 18:00" in the reader's locale. */
export function formatWhen(date: Date, locale: string): string {
  return date.toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * Sends one decision and says what happened. Returns the result so the
 * caller can open the time choice on `needs_time`.
 */
export function useApprovalDecision(onDecided?: () => void | Promise<void>) {
  const { user } = useAuth()
  const t = useTranslations('posts.approval')
  const locale = useLocale()
  const [busy, setBusy] = React.useState<Decision | null>(null)

  const announce = (result: DecisionResult) => {
    switch (result.kind) {
      case 'approved':
        toast.success(
          result.sent === 'scheduled' && result.at
            ? t('approvedScheduled', { when: formatWhen(result.at, locale) })
            : t('approvedPublishing')
        )
        return
      case 'changes_sent':
        toast.success(t('changesSent'))
        return
      case 'stale':
        toast.info(t('stale'))
        return
      case 'forbidden':
        toast.error(t('forbidden'))
        return
      case 'too_far':
        toast.error(t('tooFar'))
        return
      case 'refused':
        toast.error(t('refused'), result.message ? { description: result.message } : undefined)
        return
      case 'needs_time':
        // The panel opens the time choice; nothing to toast.
        return
    }
  }

  const decide = async (
    post: ReviewablePost,
    input: { decision: Decision; note?: string; at?: Date },
    options: { quiet?: boolean } = {}
  ): Promise<DecisionResult | null> => {
    if (!user) return null
    setBusy(input.decision)
    try {
      const result = await sendDecision(await user.getIdToken(), post.id, input)
      if (!options.quiet) announce(result)
      if (result.kind === 'approved' || result.kind === 'changes_sent' || result.kind === 'stale') {
        await onDecided?.()
      }
      return result
    } catch (error) {
      reportClientFailure(error, 'approval.decide')
      if (!options.quiet) toast.error(t('failed'))
      return null
    } finally {
      setBusy(null)
    }
  }

  return { decide, busy }
}

/**
 * Approve, with the "its time has passed" check first: a post that asked for
 * a time now behind us opens the choice instead of publishing on the spot.
 */
export function useApproveAction(
  onDecided: (() => void | Promise<void>) | undefined,
  openTime: () => void
) {
  const { decide, busy } = useApprovalDecision(onDecided)
  const approve = async (post: ReviewablePost) => {
    if (intentHasPassed(post, new Date())) {
      openTime()
      return
    }
    const result = await decide(post, { decision: 'approve' })
    if (result?.kind === 'needs_time') openTime()
  }
  return { approve, decide, busy }
}

/** The inline panel: a note to send back, or the choice for a time that passed. */
export function ApprovalPanel({
  post,
  mode,
  onClose,
  onDecided,
  className,
}: {
  post: ReviewablePost
  mode: ApprovalPanelMode
  onClose: () => void
  onDecided?: () => void | Promise<void>
  className?: string
}) {
  const t = useTranslations('posts.approval')
  const locale = useLocale()
  const { decide, busy } = useApprovalDecision(onDecided)
  const [note, setNote] = React.useState('')
  const [timeError, setTimeError] = React.useState<string | null>(null)
  const [date, setDate] = React.useState(() => format(nextHour(), 'yyyy-MM-dd'))
  const [time, setTime] = React.useState(() => format(nextHour(), 'HH:mm'))

  const intent = approvalOf(post)?.intent
  const askedFor = intent?.kind === 'at' ? approvalDate(intent.at) : null

  const sendChanges = async () => {
    const result = await decide(post, { decision: 'changes', note: note.trim() || undefined })
    if (result && (result.kind === 'changes_sent' || result.kind === 'stale')) onClose()
  }

  const approve = async (at?: Date) => {
    if (at && at.getTime() <= Date.now()) {
      setTimeError(t('pickFuture'))
      return
    }
    setTimeError(null)
    const result = await decide(post, { decision: 'approve', at })
    if (!result) return
    if (result.kind === 'needs_time') setTimeError(t('pickFuture'))
    else if (result.kind === 'approved' || result.kind === 'stale') onClose()
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={cn('flex flex-col gap-3 px-4 py-3.5 bg-flame-tint/40 border-l-2 border-l-flame', className)}
    >
      {mode === 'changes' ? (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('noteLabel')}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('notePlaceholder')}
              maxLength={2000}
              rows={3}
              autoFocus
              className="w-full px-3 py-2 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink resize-y"
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onClose} disabled={!!busy} className={raisedButtonClass('neutral', 'sm')}>
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={sendChanges}
              disabled={!!busy}
              className={raisedButtonClass('primary', 'sm')}
            >
              <Send className="w-3.5 h-3.5" />
              {busy === 'changes' ? t('sending') : t('send')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="font-sans text-[13px] text-ink">
            {t('timePassed', { when: askedFor ? formatWhen(askedFor, locale) : '' })}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              onClick={() => approve()}
              disabled={!!busy}
              className={raisedButtonClass('primary', 'sm')}
            >
              <Send className="w-3.5 h-3.5" />
              {busy === 'approve' ? t('approving') : t('publishNow')}
            </button>
            <div className="flex flex-col gap-1.5 min-w-[240px]">
              <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('orPickTime')}</span>
              <DateTimePicker date={date} time={time} onDateChange={setDate} onTimeChange={setTime} />
            </div>
            <button
              type="button"
              onClick={() => approve(combine(date, time))}
              disabled={!!busy || !date || !time}
              className={raisedButtonClass('neutral', 'sm')}
            >
              <Check className="w-3.5 h-3.5" />
              {t('approveForTime')}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={!!busy}
              aria-label={t('cancel')}
              className="ml-auto w-8 h-8 flex items-center justify-center rounded-[4px] text-[#8C857D] hover:text-ink hover:bg-band transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {timeError && <p className="font-sans text-[12px] text-danger">{timeError}</p>}
        </>
      )}
    </div>
  )
}

/** Approve and Request changes as buttons, for the post details page header. */
export function ApprovalButtons({
  onApprove,
  onRequestChanges,
  approving,
  className,
}: {
  onApprove: () => void
  onRequestChanges: () => void
  approving: boolean
  className?: string
}) {
  const t = useTranslations('posts.approval')
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <button type="button" onClick={onRequestChanges} className={flatButtonClass()}>
        <MessageSquareText className="w-3.5 h-3.5" />
        {t('requestChanges')}
      </button>
      <button type="button" onClick={onApprove} disabled={approving} className={flatButtonClass('primary')}>
        <Check className="w-3.5 h-3.5" />
        {approving ? t('approving') : t('approve')}
      </button>
    </div>
  )
}

function nextHour(): Date {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  return d
}

/** 'YYYY-MM-DD' and 'HH:mm', in the reader's own zone, as the schedule modal reads them. */
function combine(date: string, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number)
  const at = new Date(`${date}T00:00:00`)
  at.setHours(hours, minutes, 0, 0)
  return at
}
