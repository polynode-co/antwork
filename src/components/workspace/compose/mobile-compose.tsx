'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, CalendarClock, Check, CheckCircle2, ChevronRight, Eye, Images, ImagePlus, Send, Smartphone, Timer } from 'lucide-react'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { flatButtonClass } from '@/components/ui/flat-button'
import { ComposePreviewCard } from '@/components/workspace/compose/compose-preview-card'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { isMediaRequired, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs'
import type { SuggestedTime } from '@/lib/compose/suggested-times'
import { suggestionReason } from './suggested-time-chips'
import { cn } from '@/lib/utils'
import { useScheduleAheadDays } from '@/hooks/use-schedule-ahead-days'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * Compose on a phone, from "Compose — mobile flow" in antwork.pen
 * (2026-10-10): write → where → when → check.
 *
 * Where is the picture-only account picker in the editor card
 * (ComposeAccountPicker). This file holds the rest: the bottom bar, the alert for an account that cannot go out, the
 * schedule sheet and the preview sheet. Desktop keeps its right-hand rail.
 */

const SHEET = 'max-h-[90dvh] bg-paper border-t border-rule rounded-t-[16px] [&>div:first-child]:bg-[#D8D3C9] [&>div:first-child]:w-10 [&>div:first-child]:h-[5px] [&>div:first-child]:mt-2.5'

const nameOf = (a: SocialAccount) => a.accountName || a.accountHandle || getPlatformDisplayName(a.platform)

/** An account that cannot go out, and why, in the user's terms. */
export interface BlockedTarget {
  account: SocialAccount
  /** True when the only problem is missing media the platform requires. */
  needsMedia: boolean
  /**
   * True when TikTok is waiting for who can see the video (the server's
   * `settingsRequired`, refused at send as `tiktok_privacy_required`).
   */
  needsAudience: boolean
}

export function blockedTargets(
  editPlatforms: string[],
  accounts: SocialAccount[],
  validations: Record<string, boolean>,
  mediaCount: number,
  audienceMissing: ReadonlySet<string> = new Set()
): BlockedTarget[] {
  return editPlatforms
    .filter((id) => validations[id] === false)
    .map((id) => accounts.find((a) => a.id === id))
    .filter((a): a is SocialAccount => Boolean(a))
    .map((account) => {
      const needsMedia = mediaCount === 0 && isMediaRequired(account.platform.toLowerCase())
      return { account, needsMedia, needsAudience: !needsMedia && audienceMissing.has(account.id) }
    })
}

/**
 * Why nothing chosen can go out on a phone, or null when something can: the
 * publisher-only send block, else every chosen account blocked. A TikTok
 * draft with no audience says so, because that is what the server refuses
 * (`tiktok_privacy_required`).
 */
export function useMobileSendBlock(
  editPlatforms: string[],
  blocked: BlockedTarget[],
  sendBlockedReason: string | null
): string | null {
  const t = useTranslations('compose.mobile')
  if (sendBlockedReason) return sendBlockedReason
  const blockedIds = new Set(blocked.map((b) => b.account.id))
  if (editPlatforms.length === 0 || editPlatforms.some((id) => !blockedIds.has(id))) return null
  const audience = blocked.find((b) => b.needsAudience)
  return audience
    ? t('needsAudience', { platform: getPlatformDisplayName(audience.account.platform) })
    : t('nothingSendable')
}

/** Above the editor: which account cannot go out and the way out of it. */
export function MobileBlockedAlert({
  blocked,
  onChooseAudience,
}: {
  blocked: BlockedTarget[]
  /** Opens the account's TikTok settings, where the audience is chosen. */
  onChooseAudience?: (accountId: string) => void
}) {
  const t = useTranslations('compose.mobile')
  if (blocked.length === 0) return null
  const first = blocked[0]
  const platform = getPlatformDisplayName(first.account.platform)
  const video = getRequiredMediaTypes(first.account.platform.toLowerCase()).join() === 'video'
  return (
    <div role="alert" className="flex items-start gap-2.5 py-3 border-y border-rule">
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-danger" aria-hidden />
      <div className="flex flex-col gap-0.5 min-w-0">
        <p className="font-sans text-[13.5px] font-semibold text-ink">
          {first.needsMedia
            ? t(video ? 'needsVideo' : 'needsMedia', { platform })
            : first.needsAudience
              ? t('needsAudience', { platform })
              : t('breaksRules', { name: nameOf(first.account), platform })}
          {blocked.length > 1 ? ` ${t('andMore', { count: blocked.length - 1 })}` : ''}
        </p>
        <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
          {first.needsMedia ? t('needsMediaHint') : first.needsAudience ? t('needsAudienceHint') : t('breaksRulesHint')}
        </p>
        {first.needsAudience && onChooseAudience && (
          <button
            type="button"
            onClick={() => onChooseAudience(first.account.id)}
            className="self-start inline-flex items-center gap-1 py-1 font-sans text-[13px] font-semibold text-flame"
          >
            {t('chooseAudience')}
            <ChevronRight className="w-3.5 h-3.5" aria-hidden />
          </button>
        )}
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
  reviewsOnYouTubePage = false,
  isPosting,
  onSchedule,
  onPostNow,
  onAddMedia,
  onChooseAudience,
}: {
  editPlatforms: string[]
  accounts: SocialAccount[]
  blocked: BlockedTarget[]
  /**
   * A TikTok rule only the publisher refuses (the validation bar's
   * `onSendBlockChange`): Schedule and Post are disabled, for every account.
   */
  sendBlockedReason?: string | null
  /** Only a YouTube version: the press opens it on the YouTube page, and sends nothing. */
  reviewsOnYouTubePage?: boolean
  isPosting: boolean
  onSchedule?: () => void
  onPostNow?: () => void
  onAddMedia: () => void
  /** Opens a TikTok account's settings, where the audience is chosen. */
  onChooseAudience?: (accountId: string) => void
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
  // Every chosen account is blocked: Schedule would only be refused by the
  // server (a TikTok draft with no audience: each tap a 400).
  const nothingSendable = hasTargets && sendable.length === 0
  const audienceTarget = nothingSendable ? blocked.find((b) => b.needsAudience) : undefined

  const postLabel = !hasTargets
    ? t('post')
    : reviewsOnYouTubePage
    ? t('reviewForYouTube')
    : blocked.length > 0
      ? sendableNames.length === 1
        ? t('postTo', { name: sendableNames[0] })
        : t('postToCount', { count: sendable.length })
      : editPlatforms.length > 1
        ? t('postToCount', { count: editPlatforms.length })
        : t('post')

  return (
    <div data-mobile-compose-bar className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-2 px-4 pt-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-paper border-t border-rule">
      {sendBlockedReason ? (
        <span role="status" className="font-sans text-[12px] text-danger">{sendBlockedReason}</span>
      ) : audienceTarget ? (
        <span role="status" className="font-sans text-[12px] text-danger">
          {t('needsAudience', { platform: getPlatformDisplayName(audienceTarget.account.platform) })}
        </span>
      ) : blocked.length > 0 && sendable.length > 0 && (
        <span className="font-mono text-[11px] text-ink-muted truncate">
          {t('partialNote', { count: blocked.length })} · {blocked.map((b) => getPlatformDisplayName(b.account.platform)).join(', ')}
        </span>
      )}
      <div className="flex gap-2.5">
        {mediaFix ? (
          <button
            type="button"
            onClick={onAddMedia}
            className={flatButtonClass('neutral', 'sm', 'flex-1 h-12 text-[15px]')}
          >
            <ImagePlus className="w-4 h-4" />
            {t('addMedia')}
          </button>
        ) : audienceTarget && onChooseAudience ? (
          <button
            type="button"
            onClick={() => onChooseAudience(audienceTarget.account.id)}
            className={flatButtonClass('neutral', 'sm', 'flex-1 h-12 text-[15px]')}
          >
            <Eye className="w-4 h-4" />
            {t('chooseAudience')}
          </button>
        ) : (
          onSchedule && (
            <button
              type="button"
              onClick={onSchedule}
              disabled={!hasTargets || nothingSendable || Boolean(sendBlockedReason)}
              className={flatButtonClass('neutral', 'sm', 'flex-1 h-12 text-[15px]')}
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
            className={flatButtonClass('primary', 'sm', 'flex-1 h-12 text-[15px]')}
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
  blockedReason = null,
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
  /**
   * Why nothing chosen can go out (every account blocked, or a send block):
   * the button stays disabled with this said above it, since the server would
   * refuse the schedule.
   */
  blockedReason?: string | null
}) {
  const t = useTranslations('compose.mobile')
  const locale = useLocale()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [now] = React.useState(() => new Date())
  // Free's window as the date input's `max`, like the desktop picker; any
  // time on a paid plan or a plan not read here (the server still checks).
  const aheadDays = useScheduleAheadDays()
  const lastDay = aheadDays === null ? undefined : toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + aheadDays))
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
            <DrawerTitle className="font-ibm-plex text-[20px] font-light text-ink">{t('whenTitle')}</DrawerTitle>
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
                    'flex flex-col items-center gap-0.5 py-2 rounded-[6px] border font-sans',
                    on ? 'bg-ink border-ink text-white' : 'bg-white border-rule text-ink'
                  )}
                >
                  <span className={cn('text-[10.5px]', on ? 'text-white/80' : 'text-ink-muted')}>{dayLabel(d, i)}</span>
                  <span className="text-[13px] font-semibold">{d.getDate()}</span>
                </button>
              )
            })}
            <label
              className={cn(
                'relative flex flex-col items-center justify-center gap-0.5 py-2 rounded-[6px] border font-sans text-[12px]',
                scheduledDate && !days.some((d) => toISODate(d) === scheduledDate)
                  ? 'bg-ink border-ink text-white'
                  : 'bg-white border-rule text-ink-muted'
              )}
            >
              {t('pick')}
              <input
                type="date"
                min={toISODate(now)}
                max={lastDay}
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
                    on ? 'bg-flame-tint border border-ink' : 'bg-white border border-rule'
                  )}
                >
                  <span className="font-mono text-[17px] text-ink tabular-nums">{s.time}</span>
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
                className="px-3.5 py-3 rounded-[6px] border border-ink bg-white font-mono text-[17px] text-ink"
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

          {blockedReason ? (
            <p role="status" className="font-sans text-[12.5px] text-danger">{blockedReason}</p>
          ) : past && <p className="font-sans text-[12.5px] text-danger">{t('inThePast')}</p>}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!chosenLabel || past || submitting || Boolean(blockedReason)}
            className={flatButtonClass('primary', 'sm', 'w-full h-12 text-[15px]')}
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
  onMediaClick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  previewPost: ScheduledPost | null
  accounts: SocialAccount[]
  forkedTexts: Record<string, string>
  blocked: BlockedTarget[]
  /** Opens the composer's media viewer from an image in the preview card. */
  onMediaClick?: (urls: string[], index: number) => void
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
                'shrink-0 px-3 py-1.5 rounded-[6px] border font-sans text-[12.5px]',
                a.id === current.id ? 'bg-ink border-ink text-white' : 'bg-white border-rule text-ink'
              )}
            >
              {getPlatformDisplayName(a.platform)} · {nameOf(a)}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 px-4 py-4 overflow-y-auto bg-band">
          <ComposePreviewCard post={post} account={current} onMediaClick={onMediaClick} />
          <div
            className={cn(
              'flex items-center gap-2 px-3.5 py-3 rounded-[6px] border font-sans text-[13px]',
              isBlocked ? 'border-danger/40 bg-[#FBEDEA] text-ink' : 'border-rule bg-white text-ink'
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
        <div className="px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-rule bg-paper">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={flatButtonClass('neutral', 'sm', 'w-full h-12 text-[15px]')}
          >
            {t('backToEditing')}
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  )
}

/** Under the editor: open the preview sheet (qOP2H). */
export function MobilePreviewRow({ onClick }: { onClick: () => void }) {
  const t = useTranslations('compose.mobile')
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 py-3 border-b border-rule text-left"
    >
      <Eye className="w-4 h-4 shrink-0 text-ink-soft" aria-hidden />
      <span className="flex flex-1 min-w-0 flex-col">
        <span className="font-sans text-[14px] text-ink">{t('preview')}</span>
        <span className="font-sans text-[12.5px] text-ink-muted">{t('previewSub')}</span>
      </span>
      <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden />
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
    'flex w-full items-center gap-3.5 px-3.5 py-3.5 rounded-[6px] border border-rule bg-white text-left'
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={SHEET}>
        <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-1">
            <DrawerTitle className="font-ibm-plex text-[20px] font-light text-ink">{t('addMediaTitle')}</DrawerTitle>
            <DrawerDescription className="font-sans text-[12.5px] text-ink-soft">{t('addMediaSub')}</DrawerDescription>
          </div>
          <label className={cn(row, 'cursor-pointer')}>
            <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-[6px] bg-flame-tint">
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
            <span className="flex w-10 h-10 shrink-0 items-center justify-center rounded-[6px] bg-band">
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
