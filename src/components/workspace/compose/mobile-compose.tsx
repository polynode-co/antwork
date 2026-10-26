'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, CalendarClock, Check, CheckCircle2, Eye, Images, ImagePlus, Send, Smartphone, Timer } from 'lucide-react'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { raisedClass } from '@/components/ui/raised-button'
import { ComposePreviewCard } from '@/components/workspace/compose/compose-preview-card'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { isMediaRequired, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs'
import type { SuggestedTime } from '@/lib/compose/suggested-times'
import { suggestionReason } from './suggested-time-chips'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * Compose on a phone, from "Compose — mobile flow" in antwork.pen
 * (2026-10-10): write → where → when → check.
 *
 * Where is the picture-only account picker in the editor card
 * (ComposeAccountPicker). This file holds the rest: the bottom bar, the alert for an account that cannot go out, the
 * schedule sheet and the preview sheet. Desktop keeps its right-hand rail.
 */

const SHEET = 'max-h-[90dvh] bg-paper border-t-[1.5px] border-ink rounded-t-[20px] [&>div:first-child]:bg-[#D8D3C9] [&>div:first-child]:w-10 [&>div:first-child]:h-[5px] [&>div:first-child]:mt-2.5'

const nameOf = (a: SocialAccount) => a.accountName || a.accountHandle || getPlatformDisplayName(a.platform)

/** An account that cannot go out, and why, in the user's terms. */
export interface BlockedTarget {
  account: SocialAccount
  /** True when the only problem is missing media the platform requires. */
  needsMedia: boolean
}

export function blockedTargets(
  editPlatforms: string[],
  accounts: SocialAccount[],
  validations: Record<string, boolean>,
  mediaCount: number
): BlockedTarget[] {
  return editPlatforms
    .filter((id) => validations[id] === false)
    .map((id) => accounts.find((a) => a.id === id))
    .filter((a): a is SocialAccount => Boolean(a))
    .map((account) => ({ account, needsMedia: mediaCount === 0 && isMediaRequired(account.platform.toLowerCase()) }))
}

/** Above the editor: which account cannot go out and the way out of it. */
export function MobileBlockedAlert({ blocked }: { blocked: BlockedTarget[] }) {
  const t = useTranslations('compose.mobile')
  if (blocked.length === 0) return null
  const first = blocked[0]
  const platform = getPlatformDisplayName(first.account.platform)
  const video = getRequiredMediaTypes(first.account.platform.toLowerCase()).join() === 'video'
  return (
    <div role="alert" className="flex items-start gap-2.5 px-4 py-3 bg-[#FBEDEA] border-y border-danger/40">
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-danger" aria-hidden />
      <div className="flex flex-col gap-0.5 min-w-0">
        <p className="font-sans text-[13.5px] font-semibold text-ink">
          {first.needsMedia
            ? t(video ? 'needsVideo' : 'needsMedia', { platform })
            : t('breaksRules', { name: nameOf(first.account), platform })}
          {blocked.length > 1 ? ` ${t('andMore', { count: blocked.length - 1 })}` : ''}
        </p>
        <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
          {first.needsMedia ? t('needsMediaHint') : t('breaksRulesHint')}
        </p>
      </div>
    </div>
  )
}

/**
 * The bar fixed to the bottom of the screen. Normally Schedule | Post; when an
 * account cannot go out it becomes Add media | Post to the rest, because the
 * server already skips the blocked account and the button should say so.
 */
export function MobileComposeBar({
  editPlatforms,
  accounts,
  blocked,
  sendBlockedReason = null,
  isPosting,
  onSchedule,
  onPostNow,
  onAddMedia,
}: {
  editPlatforms: string[]
  accounts: SocialAccount[]
  blocked: BlockedTarget[]
  /**
   * A TikTok rule only the publisher refuses (the validation bar's
   * `onSendBlockChange`): Schedule and Post are disabled, for every account.
   */
  sendBlockedReason?: string | null
  isPosting: boolean
  onSchedule?: () => void
  onPostNow?: () => void
  onAddMedia: () => void
}) {
  const t = useTranslations('compose.mobile')
  const blockedIds = new Set(blocked.map((b) => b.account.id))
  const sendable = editPlatforms.filter((id) => !blockedIds.has(id))
  const sendableNames = sendable
    .map((id) => accounts.find((a) => a.id === id))
    .filter((a): a is SocialAccount => Boolean(a))
    .map((a) => getPlatformDisplayName(a.platform))
  const hasTargets = editPlatforms.length > 0
  const mediaFix = blocked.some((b) => b.needsMedia)

  const postLabel = !hasTargets
    ? t('post')
    : blocked.length > 0
      ? sendableNames.length === 1
        ? t('postTo', { name: sendableNames[0] })
        : t('postToCount', { count: sendable.length })
      : editPlatforms.length > 1
        ? t('postToCount', { count: editPlatforms.length })
        : t('post')

  return (
    <div data-mobile-compose-bar className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-paper border-t-[1.5px] border-ink">
      {sendBlockedReason ? (
        <span role="status" className="font-sans text-[12px] text-danger">{sendBlockedReason}</span>
      ) : blocked.length > 0 && sendable.length > 0 && (
        <span className="font-sans text-[12px] text-ink-muted">{t('partialNote', { count: blocked.length })}</span>
      )}
      <div className="flex gap-2.5">
        {mediaFix ? (
          <button
            type="button"
            onClick={onAddMedia}
            className={raisedClass('neutral', 'flex-1 justify-center gap-2 py-3.5 font-sans text-[15px] font-semibold')}
          >
            <ImagePlus className="w-4 h-4" />
            {t('addMedia')}
          </button>
        ) : (
          onSchedule && (
            <button
              type="button"
              onClick={onSchedule}
              disabled={!hasTargets || Boolean(sendBlockedReason)}
              className={raisedClass('neutral', 'flex-1 justify-center gap-2 py-3.5 font-sans text-[15px] font-semibold disabled:opacity-45')}
            >
              <CalendarClock className="w-4 h-4" />
              {t('schedule')}
            </button>
          )
        )}
        {onPostNow && (
          <button
            type="button"
            onClick={onPostNow}
            disabled={isPosting || !hasTargets || sendable.length === 0 || Boolean(sendBlockedReason)}
            className={raisedClass('primary', 'flex-1 justify-center gap-2 py-3.5 font-sans text-[15px] font-semibold disabled:opacity-45')}
          >
            <Send className="w-4 h-4" />
            {postLabel}
          </button>
        )}
      </div>
    </div>
  )
}

const toISODate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * When: day chips, then times suggested from the workspace's own results.
 * Each tap writes the date or time straight to the page's state, so the
 * button only has to submit what is already chosen.
 */
export function MobileScheduleSheet({
  open,
  onOpenChange,
  suggestions,
  scheduledDate,
  scheduledTime,
  onDateChange,
  onTimeChange,
  onSchedule,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The suggested times, computed by the canvas (best times when the account is known). */
  suggestions: SuggestedTime[]
  scheduledDate: string
  scheduledTime: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  onSchedule: () => void | Promise<void>
}) {
  const t = useTranslations('compose.mobile')
  const locale = useLocale()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [now] = React.useState(() => new Date())
  const days = React.useMemo(
    () => Array.from({ length: 4 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)),
    [now]
  )
  const times = suggestions
  const [customTime, setCustomTime] = React.useState(false)
  // The sheet stays open until the schedule request returns, so without this
  // its button kept taking taps: three on 2026-10-16 scheduled one reel three
  // times. The page guards the send as well; this is what the user sees.
  const [submitting, setSubmitting] = React.useState(false)
  const submit = async () => {
    setSubmitting(true)
    try {
      await onSchedule()
    } finally {
      setSubmitting(false)
    }
  }

  // Open on tomorrow at the best time when nothing is chosen yet, so the
  // button is usable on the first tap.
  React.useEffect(() => {
    if (!open) return
    if (!scheduledDate) onDateChange(toISODate(days[1]))
    if (!scheduledTime && times[0]) onTimeChange(times[0].time)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const dayLabel = (d: Date, i: number) =>
    i === 0 ? t('today') : i === 1 ? t('tomorrow') : new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d)
  const chosen = scheduledDate ? new Date(`${scheduledDate}T${scheduledTime || '00:00'}:00`) : null
  const past = chosen !== null && chosen.getTime() < Date.now()
  const chosenLabel =
    chosen && scheduledTime
      ? `${new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(chosen)} ${chosen.getDate()} · ${scheduledTime}`
      : ''

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={SHEET}>
        <div className="flex flex-col gap-3.5 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto">
          <div className="flex flex-col gap-1">
            <DrawerTitle className="font-ibm-plex text-[19px] font-bold text-ink">{t('whenTitle')}</DrawerTitle>
            <DrawerDescription className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
              {t('whenSub', { tz })}
            </DrawerDescription>
          </div>

          <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('day')}</span>
          <div className="grid grid-cols-5 gap-1.5">
            {days.map((d, i) => {
              const iso = toISODate(d)
              const on = scheduledDate === iso
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => onDateChange(iso)}
                  className={cn(
                    'flex flex-col items-center gap-0.5 py-2 rounded-[8px] border font-sans',
                    on ? 'bg-ink border-ink text-white' : 'bg-paper border-[#D8D3C9] text-ink'
                  )}
                >
                  <span className={cn('text-[10.5px]', on ? 'text-white/80' : 'text-ink-muted')}>{dayLabel(d, i)}</span>
                  <span className="text-[13px] font-semibold">{d.getDate()}</span>
                </button>
              )
            })}
            <label
              className={cn(
                'relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-[8px] border font-sans text-[12px] font-semibold',
                scheduledDate && !days.some((d) => toISODate(d) === scheduledDate)
                  ? 'bg-ink border-ink text-white'
                  : 'bg-paper border-[#D8D3C9] text-ink'
              )}
            >
              {t('pick')}
              <input
                type="date"
                min={toISODate(now)}
                value={scheduledDate}
                onChange={(e) => e.target.value && onDateChange(e.target.value)}
                className="absolute inset-0 opacity-0"
                aria-label={t('pick')}
              />
            </label>
          </div>

          <span className="font-sans text-[12.5px] font-semibold text-ink-soft">{t('suggested')}</span>
          <div className="flex flex-col gap-2">
            {times.map((s) => {
              const on = scheduledTime === s.time && !customTime
              return (
                <button
                  key={s.time}
                  type="button"
                  onClick={() => {
                    setCustomTime(false)
                    onTimeChange(s.time)
                  }}
                  className={cn(
                    'flex items-center gap-3 px-3.5 py-3 rounded-[6px] text-left',
                    on ? 'bg-flame-tint border-[1.5px] border-ink' : 'bg-paper border border-[#D8D3C9]'
                  )}
                >
                  <span className="font-ibm-plex text-[18px] font-bold text-ink tabular-nums">{s.time}</span>
                  <span className="flex-1 font-sans text-[12.5px] text-ink-soft">
                    {suggestionReason(s, t)}
                  </span>
                  {on && <CheckCircle2 className="w-[18px] h-[18px] text-flame" aria-hidden />}
                </button>
              )
            })}
            {customTime ? (
              <input
                type="time"
                autoFocus
                value={scheduledTime}
                onChange={(e) => e.target.value && onTimeChange(e.target.value)}
                className="px-3.5 py-3 rounded-[6px] border-[1.5px] border-ink bg-paper font-ibm-plex text-[18px] font-bold text-ink"
              />
            ) : (
              <button
                type="button"
                onClick={() => setCustomTime(true)}
                className="self-start inline-flex items-center gap-1.5 py-1 font-sans text-[13px] font-semibold text-flame"
              >
                <Timer className="w-3.5 h-3.5" aria-hidden />
                {t('anotherTime')}
              </button>
            )}
          </div>

          {past && <p className="font-sans text-[12.5px] text-danger">{t('inThePast')}</p>}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!chosenLabel || past || submitting}
            className={raisedClass('primary', 'w-full justify-center gap-2 py-3.5 font-sans text-[15px] font-semibold disabled:opacity-45')}
          >
            <CalendarClock className="w-4 h-4" />
            {chosenLabel ? t('scheduleFor', { when: chosenLabel }) : t('schedule')}
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/** Check: the post as each chosen account will show it, one tab per account. */
export function MobilePreviewSheet({
  open,
  onOpenChange,
  previewPost,
  accounts,
  forkedTexts,
  blocked,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  previewPost: ScheduledPost | null
  accounts: SocialAccount[]
  forkedTexts: Record<string, string>
  blocked: BlockedTarget[]
}) {
  const t = useTranslations('compose.mobile')
  const [active, setActive] = React.useState<string | null>(null)
  const current = accounts.find((a) => a.id === active) ?? accounts[0]
  if (!previewPost || !current) return null
  const post =
    forkedTexts[current.id] === undefined
      ? previewPost
      : { ...previewPost, content: { ...previewPost.content, text: forkedTexts[current.id] } }
  const isBlocked = blocked.some((b) => b.account.id === current.id)

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={SHEET}>
        <DrawerTitle className="sr-only">{t('preview')}</DrawerTitle>
        <DrawerDescription className="sr-only">{t('previewSub')}</DrawerDescription>
        <div className="flex gap-2 px-4 pt-3 pb-3 overflow-x-auto border-b border-rule">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setActive(a.id)}
              className={cn(
                'shrink-0 px-3 py-1.5 rounded-full border font-sans text-[12.5px] font-semibold',
                a.id === current.id ? 'bg-ink border-ink text-white' : 'bg-paper border-[#D8D3C9] text-ink'
              )}
            >
              {getPlatformDisplayName(a.platform)} · {nameOf(a)}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 px-4 py-4 overflow-y-auto bg-band">
          <ComposePreviewCard post={post} account={current} />
          <div
            className={cn(
              'flex items-center gap-2 px-3.5 py-3 rounded-[4px] border-[1.5px] font-sans text-[13px]',
              isBlocked ? 'border-danger bg-[#FBEDEA] text-ink' : 'border-ink bg-paper text-ink'
            )}
          >
            {isBlocked ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-danger" aria-hidden />
            ) : (
              <Check className="w-4 h-4 shrink-0 text-ok" aria-hidden />
            )}
            {isBlocked ? t('previewBlocked') : t('previewOk')}
          </div>
        </div>
        <div className="px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t-[1.5px] border-ink bg-paper">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={raisedClass('neutral', 'w-full justify-center py-3.5 font-sans text-[15px] font-semibold')}
          >
            {t('backToEditing')}
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/** Phone header button, beside Save draft ("Compose — mobile flow"). */
export function MobilePreviewButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const t = useTranslations('compose.mobile')
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={t('preview')}
      className="md:hidden flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px] border-ink bg-paper text-ink shadow-[0_2px_0_0_theme(colors.lift)] disabled:opacity-40"
    >
      <Eye className="w-[17px] h-[17px]" />
    </button>
  )
}

/**
 * Add media as a sheet, like Schedule: straight to the phone's picker (which
 * offers the camera and the photo library), or the workspace library.
 */
export function MobileAddMediaSheet({
  open,
  onOpenChange,
  accept,
  onFiles,
  onLibrary,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accept: string
  onFiles: (files: File[]) => void
  onLibrary: () => void
}) {
  const t = useTranslations('compose.mobile')
  const row =
    'flex w-full items-center gap-3.5 px-3.5 py-3.5 rounded-[6px] border-[1.5px] border-ink bg-paper text-left shadow-[0_2px_0_0_theme(colors.lift)]'
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={SHEET}>
        <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-1">
            <DrawerTitle className="font-ibm-plex text-[19px] font-bold text-ink">{t('addMediaTitle')}</DrawerTitle>
            <DrawerDescription className="font-sans text-[12.5px] text-ink-soft">{t('addMediaSub')}</DrawerDescription>
          </div>
          <label className={cn(row, 'cursor-pointer')}>
            <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-[8px] bg-flame-tint">
              <Smartphone className="w-5 h-5 text-flame" aria-hidden />
            </span>
            <span className="flex flex-col">
              <span className="font-sans text-[15px] font-semibold text-ink">{t('fromPhone')}</span>
              <span className="font-sans text-[12.5px] text-ink-muted">{t('fromPhoneSub')}</span>
            </span>
            <input
              type="file"
              multiple
              accept={accept}
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (files.length) {
                  onOpenChange(false)
                  onFiles(files)
                }
              }}
            />
          </label>
          <button
            type="button"
            className={row}
            onClick={() => {
              onOpenChange(false)
              onLibrary()
            }}
          >
            <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-[8px] bg-band">
              <Images className="w-5 h-5 text-ink" aria-hidden />
            </span>
            <span className="flex flex-col">
              <span className="font-sans text-[15px] font-semibold text-ink">{t('fromLibrary')}</span>
              <span className="font-sans text-[12.5px] text-ink-muted">{t('fromLibrarySub')}</span>
            </span>
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
