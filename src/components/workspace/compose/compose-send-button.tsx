'use client'

import React from 'react'
import { isPastSchedule } from '@/lib/compose/schedule-time'
import { useTranslations } from 'next-intl'
import { CalendarClock, Loader2, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

/**
 * The one orange action of the compose page, in its top bar (bWrAL):
 * "Schedule", "Schedule 3 posts" or "Schedule 3 of 4" in schedule mode,
 * "Post Now" and its counts in now mode. The rail's "When to publish" picks
 * the mode; this sends.
 *
 * The count is what the send will actually do. An account whose copy breaks
 * its own platform's rules is excluded by the server anyway, so the label
 * says "3 of 4" rather than letting the result summary surprise anyone.
 */
export function ComposeSendButton({
  publishMode,
  editPlatforms,
  platformValidations,
  hasAccounts,
  sendBlockedReason,
  isReadOnly,
  updatesScheduled = false,
  reviewsOnYouTubePage = false,
  isPosting,
  isSavingDraft,
  scheduledDate,
  scheduledTime,
  onSchedule,
  onPostNow,
  cue = 0,
  className,
}: {
  publishMode: 'now' | 'schedule'
  editPlatforms: string[]
  platformValidations: Record<string, boolean>
  hasAccounts: boolean
  sendBlockedReason: string | null
  isReadOnly: boolean
  /** A scheduled post is open: in schedule mode the send saves it in place ("Update"). */
  updatesScheduled?: boolean
  /** Only a YouTube version: the press opens it on the YouTube page, and sends nothing. */
  reviewsOnYouTubePage?: boolean
  isPosting: boolean
  isSavingDraft: boolean
  scheduledDate?: string
  scheduledTime?: string
  onSchedule?: () => void
  onPostNow?: () => void
  /**
   * Each increase flashes a ring around the button once. The page bumps it
   * when the already-selected "When to publish" segment is pressed, the
   * press people made expecting it to send (#3413).
   */
  cue?: number
  className?: string
}) {
  const t = useTranslations('compose.actions')
  const scheduling = publishMode === 'schedule'
  // A chosen time goes stale while the post is being written, so the clock is
  // read again every half minute instead of once at render. The page checks
  // once more on the press, which covers the seconds in between.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!scheduling) return
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [scheduling])
  const onSend = scheduling ? onSchedule : onPostNow
  if (!onSend) return null

  const sendableCount = editPlatforms.filter(id => platformValidations[id] !== false).length
  /** "Schedule" / "Schedule 3 posts" / "Schedule 2 of 3". */
  const sendLabel = (single: string, all: string, partial: string) => {
    if (editPlatforms.length <= 1) return t(single)
    if (sendableCount === editPlatforms.length) return t(all, { count: editPlatforms.length })
    return t(partial, { count: sendableCount, total: editPlatforms.length })
  }

  // Blocked only when NOTHING can go. With several accounts selected, one bad
  // version excludes that account and the rest still send; the label says how
  // many.
  const nothingSendable = editPlatforms.length === 0 || sendableCount === 0
  const missingTime = scheduling && (!scheduledDate || !scheduledTime)
  const pastTime = scheduling && isPastSchedule(scheduledDate, scheduledTime, now)
  const isDisabled =
    isReadOnly || !hasAccounts || isSavingDraft || nothingSendable || Boolean(sendBlockedReason) ||
    missingTime || pastTime || (!scheduling && isPosting)
  const disabledReason = (() => {
    if (isReadOnly) return t('disabledReasons.postIsReadOnly')
    if (!hasAccounts) return t('disabledReasons.noAccountsConnected')
    if (!scheduling && isPosting) return t('disabledReasons.currentlyPosting')
    if (isSavingDraft) return t('disabledReasons.currentlySavingDraft')
    if (sendBlockedReason) return sendBlockedReason
    if (nothingSendable) {
      if (editPlatforms.length === 0) return t('disabledReasons.noPlatformSelected')
      return t('disabledReasons.contentValidationFailed')
    }
    if (missingTime) return t('disabledReasons.noDateTimeSelected')
    if (pastTime) return t('disabledReasons.timeInPast')
    return ''
  })()

  const [single, all, partial] = scheduling
    ? updatesScheduled ? ['update', 'updateAll', 'updatePartial'] : ['schedule', 'scheduleAll', 'schedulePartial']
    : ['postNow', 'postNowAll', 'postNowPartial']
  // The button keeps one width while accounts are picked: it is as wide as
  // the longest label its mode can show, two-digit counts included. When the
  // label grew with the count, "Save draft" beside it slid left, and a click
  // where it had been landed on this button and published (2026-11-20).
  const widestLabels = [...(reviewsOnYouTubePage ? [t('reviewForYouTube')] : []), t(single), t(all, { count: 88 }), t(partial, { count: 88, total: 88 })]
  const label = reviewsOnYouTubePage ? t('reviewForYouTube') : sendLabel(single, all, partial)

  const Icon = !scheduling && isPosting ? Loader2 : scheduling ? CalendarClock : Send
  const button = (
    <button
      type="button"
      onClick={onSend}
      disabled={isDisabled}
      data-compose-send
      // The name is the visible label alone. The sizers below are hidden
      // from assistive tech too, but a reader that takes the text content
      // read all four ("Post Now Post Now Post to 88 accounts ...").
      aria-label={label}
      className={flatButtonClass('primary', 'sm', cn('relative', className))}
    >
      {/* Keyed by the cue, so every press remounts it and the fade plays
          again; it ends transparent and needs no timer to clear. */}
      {cue > 0 && (
        <span
          key={cue}
          aria-hidden="true"
          data-send-cue
          className="pointer-events-none absolute -inset-[3px] rounded-[8px] shadow-[0_0_0_3px_rgba(255,109,31,0.45)] animate-send-cue"
        />
      )}
      <Icon className={cn('h-3.5 w-3.5 shrink-0', !scheduling && isPosting && 'animate-spin')} aria-hidden />
      <span className="grid justify-items-center">
        <span className="col-start-1 row-start-1 truncate">{label}</span>
        {widestLabels.map((sizer, i) => (
          <span
            key={i}
            aria-hidden="true"
            data-send-sizer
            className="invisible pointer-events-none select-none col-start-1 row-start-1 whitespace-nowrap"
          >
            {sizer}
          </span>
        ))}
      </span>
    </button>
  )

  if (!isDisabled || !disabledReason) return button
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-not-allowed">{button}</span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="bg-ink text-paper border-ink font-sans text-[12px] max-w-[260px]">
          {disabledReason}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
