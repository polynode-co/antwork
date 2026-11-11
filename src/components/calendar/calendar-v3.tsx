'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import {
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Hourglass,
  List,
  Move,
  Plus,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import type { ScheduledPost } from '@/types/database'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'

/**
 * Calendar v3 ("WS · Calendar v3" in antwork.pen, frames mDkvy, A3AQxr, W4NCR,
 * kTrDN, 2026-11-11): the pieces the page lays out. Status reads by the Posts
 * v3 icons plus a tint, never by a pastel fill alone: failed is a red tint,
 * to approve an orange one, published goes quiet with a green check, and
 * scheduled is plain ink.
 */

export type PostStatus = 'scheduled' | 'published' | 'failed' | 'pending_approval' | 'unknown'
export type CalendarView = 'month' | 'week' | 'list'

const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'list'] as const
const VIEW_ICON: Record<CalendarView, LucideIcon> = { month: CalendarDays, week: CalendarRange, list: List }

const STATUS_LOOK: Record<
  PostStatus,
  { icon: LucideIcon; iconClass: string; tint: string; time: string; caption: string }
> = {
  scheduled: { icon: CalendarClock, iconClass: 'text-ink', tint: '', time: 'text-ink', caption: 'text-ink' },
  published: { icon: CircleCheck, iconClass: 'text-ok', tint: '', time: 'text-ink-muted', caption: 'text-ink-soft' },
  failed: { icon: TriangleAlert, iconClass: 'text-danger', tint: 'bg-[#FDF3F1]', time: 'text-danger', caption: 'text-ink' },
  pending_approval: { icon: Hourglass, iconClass: 'text-flame', tint: 'bg-flame-tint', time: 'text-flame', caption: 'text-ink' },
  // A status the app cannot place: quiet, never passed off as scheduled.
  unknown: { icon: TriangleAlert, iconClass: 'text-ink-muted', tint: '', time: 'text-ink-muted', caption: 'text-ink-soft' },
}

/** The mobile month's dot per status. */
const DOT_TONE: Record<PostStatus, string> = {
  scheduled: 'bg-ink',
  published: 'bg-ok',
  failed: 'bg-danger',
  pending_approval: 'bg-white border-[1.5px] border-flame',
  unknown: 'bg-ink-faint',
}

/** Local wall-clock "HH:mm". Every time on this page is the reader's own. */
export function clockTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
}

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'

/* -------------------------------------------------------------------------- */
/* Small marks                                                                */
/* -------------------------------------------------------------------------- */

export function StatusIcon({ status, className }: { status: PostStatus; className?: string }) {
  const t = useTranslations('calendarPage')
  const look = STATUS_LOOK[status]
  const Icon = look.icon
  return <Icon className={cn('shrink-0', look.iconClass, className)} aria-label={t(`status.${status}`)} />
}

function Logo({ platform, size }: { platform: string; size: number }) {
  const logo = getPlatformLogo(platform)
  const name = getPlatformDisplayName(platform)
  if (!logo) {
    return (
      <span
        style={{ width: size, height: size }}
        className="shrink-0 inline-flex items-center justify-center font-mono text-[8px] text-ink-muted"
        title={name}
      >
        {name.slice(0, 1)}
      </span>
    )
  }
  return (
    <Image
      src={logo}
      alt={name}
      title={name}
      width={size}
      height={size}
      className="shrink-0 object-contain"
      unoptimized
    />
  )
}

/** Up to three logos, then the version count: "×3". */
function Logos({ platforms, count, size = 11 }: { platforms: string[]; count?: number; size?: number }) {
  return (
    <span className="flex items-center gap-1 min-w-0">
      {platforms.filter(Boolean).slice(0, 3).map((p, i) => (
        <Logo key={`${p}-${i}`} platform={p} size={size} />
      ))}
      {count != null && (
        <span className="font-mono text-[10px] text-ink-muted tabular-nums">&times;{count}</span>
      )}
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* Entries                                                                    */
/* -------------------------------------------------------------------------- */

export interface EntryProps {
  post: ScheduledPost
  status: PostStatus
  /** Every account the entry covers: one for a plain post, N for its versions. */
  platforms: string[]
  /** Set only when the entry stands for several versions. */
  count?: number
  expanded?: boolean
  draggable?: boolean
  dimmed?: boolean
  onOpen: () => void
  onDragStart?: (e: React.DragEvent<HTMLElement>) => void
  onDragEnd?: () => void
}

/**
 * One post in a month cell or on the week board: time, logos, ×N and the
 * status icon on the first line, the caption under it. `card` is the week
 * board's ruled card with room for four lines; the month cell has one.
 */
export function EntryCard({
  post,
  status,
  platforms,
  count,
  expanded,
  draggable,
  dimmed,
  onOpen,
  onDragStart,
  onDragEnd,
  variant,
}: EntryProps & { variant: 'month' | 'card' }) {
  const t = useTranslations('calendarPage')
  const look = STATUS_LOOK[status]
  const caption = post.content?.text?.trim() || ''
  const card = variant === 'card'
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      title={caption || undefined}
      aria-expanded={count != null ? !!expanded : undefined}
      className={cn(
        'w-full flex flex-col text-left transition-colors',
        card
          ? cn('gap-1 px-2 py-1.5 rounded-[6px] border', look.tint ? cn(look.tint, 'border-transparent') : 'bg-white border-rule hover:border-rule-strong')
          : cn('gap-0.5 px-1.5 py-1 rounded-[4px]', look.tint || 'hover:bg-band'),
        dimmed ? 'opacity-40 cursor-grabbing' : 'cursor-pointer',
        FOCUS,
      )}
    >
      <span className="w-full flex items-center gap-1.5 min-w-0">
        <span className={cn('shrink-0 font-mono text-[10.5px] tabular-nums', look.time)}>
          {clockTime(post.scheduledFor)}
        </span>
        <Logos platforms={platforms} count={count} />
        <span className="flex-1" />
        {status !== 'scheduled' && <StatusIcon status={status} className="w-3 h-3" />}
        {count != null && (
          <ChevronDown
            className={cn('w-3 h-3 shrink-0 text-ink-muted transition-transform', expanded && 'rotate-180')}
            aria-hidden
          />
        )}
      </span>
      <span
        className={cn(
          'w-full font-sans break-words',
          card ? 'text-[12.5px] leading-[17px] line-clamp-4' : 'text-[12px] leading-[16px] truncate',
          look.caption,
        )}
      >
        {caption || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
      </span>
    </button>
  )
}

/** One version of an opened post: a single line under its lead entry. */
export function VersionLine({ post, status, platform, draggable, dimmed, onOpen, onDragStart, onDragEnd }: Omit<EntryProps, 'platforms' | 'count' | 'expanded'> & { platform: string }) {
  const t = useTranslations('calendarPage')
  const look = STATUS_LOOK[status]
  const caption = post.content?.text?.trim() || ''
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      title={caption || undefined}
      className={cn(
        'w-full flex items-center gap-1.5 px-1.5 py-1 rounded-[4px] border text-left transition-colors min-w-0',
        look.tint ? cn(look.tint, 'border-transparent') : 'bg-white border-rule hover:border-rule-strong',
        dimmed ? 'opacity-40 cursor-grabbing' : 'cursor-pointer',
        FOCUS,
      )}
    >
      <span className={cn('shrink-0 font-mono text-[10.5px] tabular-nums', look.time)}>{clockTime(post.scheduledFor)}</span>
      <Logo platform={platform} size={11} />
      <span className={cn('flex-1 min-w-0 truncate font-sans text-[11.5px]', look.caption === 'text-ink' ? 'text-ink-soft' : look.caption)}>
        {caption || t('noCaption')}
      </span>
      {status !== 'scheduled' && <StatusIcon status={status} className="w-3 h-3" />}
    </button>
  )
}

/**
 * A row of the List view: logo, first line and status, the time on the
 * right. A post with several versions carries the other logos and opens in
 * place; each version then gets its own indented row.
 */
export function ListRow({
  post,
  status,
  platforms,
  count,
  expanded,
  nested,
  onOpen,
}: Pick<EntryProps, 'post' | 'status' | 'platforms' | 'count' | 'expanded' | 'onOpen'> & { nested?: boolean }) {
  const t = useTranslations('calendarPage')
  const look = STATUS_LOOK[status]
  const title = firstLine(post.content?.text)
  const [lead, ...rest] = platforms
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-expanded={count != null ? !!expanded : undefined}
      className={cn(
        'w-full flex items-center gap-3 py-2.5 pr-4 text-left border-b border-rule last:border-b-0 transition-colors',
        nested ? 'pl-10 md:pl-12' : 'pl-4',
        look.tint || 'bg-white hover:bg-band/60',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40',
      )}
    >
      <Logo platform={lead ?? ''} size={nested ? 16 : 18} />
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className={cn('truncate font-sans', nested ? 'text-[13px] text-ink-soft' : 'text-[14px] font-medium text-ink')}>
          {title || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
        </span>
        <span className={cn('flex items-center gap-1.5 font-sans text-[12px]', status === 'failed' ? 'text-danger' : 'text-ink-soft')}>
          <StatusIcon status={status} className="w-3 h-3" />
          {t(`status.${status}`)}
          {count != null && rest.length > 0 && (
            <span className="ml-1">
              <Logos platforms={rest} count={count - 1} size={12} />
            </span>
          )}
        </span>
      </span>
      <span className={cn('shrink-0 font-mono text-[12px] tabular-nums', look.time === 'text-ink-muted' ? 'text-ink' : look.time)}>
        {clockTime(post.scheduledFor)}
      </span>
      {count != null && (
        <ChevronDown
          className={cn('w-3.5 h-3.5 shrink-0 text-ink-muted transition-transform', expanded && 'rotate-180')}
          aria-hidden
        />
      )}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* Day furniture                                                              */
/* -------------------------------------------------------------------------- */

/** The orange date pill a month cell and a week column put on today. */
export function TodayPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center justify-center min-w-[22px] h-[18px] px-1.5 rounded-[4px] bg-flame font-mono text-[11px] font-medium text-white tabular-nums">
      {children}
    </span>
  )
}

/** "+ post" on an empty day left this week. Opens compose; drafts nothing. */
export function FillDayButton({ label, onClick, tall }: { label: string; onClick: () => void; tall?: boolean }) {
  const t = useTranslations('calendarPage')
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'w-full flex items-center justify-center gap-1 rounded-[6px] border border-flame bg-white font-sans text-[12px] font-medium text-flame hover:bg-flame-tint transition-colors',
        tall ? 'h-16' : 'h-6',
        FOCUS,
      )}
    >
      <Plus className="w-3 h-3" aria-hidden />
      {t('gaps.fillShort')}
    </button>
  )
}

/** Where a dragged post lands: the day it moves to and the time it keeps. */
export function DropHint({ day, time }: { day: string; time: string }) {
  const t = useTranslations('calendarPage')
  return (
    <div className="pointer-events-none flex flex-col items-center gap-0.5 px-2 py-2 rounded-[6px] border border-flame bg-white text-center">
      <Move className="w-3.5 h-3.5 text-flame" aria-hidden />
      <span className="font-sans text-[12px] font-medium text-ink">{t('drop.title', { day })}</span>
      <span className="font-mono text-[10.5px] text-ink-muted">{t('drop.keeps', { time })}</span>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Controls                                                                   */
/* -------------------------------------------------------------------------- */

export function ViewSwitch({
  value,
  onChange,
  className,
}: {
  value: CalendarView
  onChange: (view: CalendarView) => void
  className?: string
}) {
  const t = useTranslations('calendarPage.viewModes')
  return (
    <div
      role="group"
      aria-label={t('label')}
      className={cn('inline-flex items-center p-[2px] border border-rule rounded-[6px] bg-white', className)}
    >
      {CALENDAR_VIEWS.map((view) => {
        const Icon = VIEW_ICON[view]
        const active = value === view
        return (
          <button
            key={view}
            type="button"
            onClick={() => onChange(view)}
            aria-pressed={active}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 h-[26px] rounded-[4px] font-sans text-[12.5px] transition-colors',
              active ? 'bg-band font-semibold text-ink' : 'text-ink-soft hover:text-ink',
              FOCUS,
            )}
          >
            <Icon className="hidden md:block w-3.5 h-3.5" aria-hidden />
            {t(view)}
          </button>
        )
      })}
    </div>
  )
}

/** ‹ Today ›, joined: the period is a position you move through. */
export function PeriodNav({
  onPrevious,
  onToday,
  onNext,
}: {
  onPrevious: () => void
  onToday?: () => void
  onNext: () => void
}) {
  const t = useTranslations('calendarPage')
  const cell = cn('h-8 flex items-center justify-center text-ink-soft hover:bg-band hover:text-ink transition-colors', 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40')
  return (
    <div className="inline-flex items-stretch border border-rule rounded-[6px] bg-white overflow-hidden">
      <button type="button" onClick={onPrevious} aria-label={t('nav.previous')} className={cn(cell, 'w-8')}>
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>
      {onToday && (
        <button
          type="button"
          onClick={onToday}
          className={cn(cell, 'px-3 border-l border-rule font-sans text-[12.5px] font-medium text-ink')}
        >
          {t('today')}
        </button>
      )}
      <button type="button" onClick={onNext} aria-label={t('nav.next')} className={cn(cell, 'w-8 border-l border-rule')}>
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

export function RefreshButton({
  onClick,
  refreshing,
  iconOnly,
}: {
  onClick: () => void
  refreshing: boolean
  iconOnly?: boolean
}) {
  const t = useTranslations('calendarPage')
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={refreshing}
      aria-label={t('refresh')}
      title={t('refresh')}
      className={flatButtonClass('neutral', 'sm', iconOnly ? 'w-8 px-0' : undefined)}
    >
      <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} aria-hidden />
      {!iconOnly && t('refreshShort')}
    </button>
  )
}

/** The marks the grid uses, so an entry reads without hovering. */
export function Legend({ showApproval, showEmpty }: { showApproval: boolean; showEmpty: boolean }) {
  const t = useTranslations('calendarPage')
  const item = 'flex items-center gap-1.5 whitespace-nowrap'
  return (
    <ul aria-label={t('legend.label')} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-sans text-[12px] text-ink-soft">
      <li className={item}>
        <span className="font-mono text-[10.5px] font-medium text-ink" aria-hidden>12:00</span>
        {t('status.scheduled')}
      </li>
      <li className={item}>
        <CircleCheck className="w-3 h-3 text-ok" aria-hidden />
        {t('status.published')}
      </li>
      {showApproval && (
        <li className={item}>
          <Hourglass className="w-3 h-3 text-flame" aria-hidden />
          {t('status.pending_approval')}
        </li>
      )}
      <li className={item}>
        <TriangleAlert className="w-3 h-3 text-danger" aria-hidden />
        {t('status.failed')}
      </li>
      {showEmpty && (
        <li className={item}>
          <Plus className="w-3 h-3 text-flame" aria-hidden />
          {t('legend.empty')}
        </li>
      )}
    </ul>
  )
}

/** The mobile month's legend: the dots, then how to read them. */
export function DotLegend({ showApproval }: { showApproval: boolean }) {
  const t = useTranslations('calendarPage')
  const statuses: PostStatus[] = showApproval
    ? ['scheduled', 'published', 'pending_approval', 'failed']
    : ['scheduled', 'published', 'failed']
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={t('legend.label')} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-sans text-[12px] text-ink-soft">
        {statuses.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={cn('w-2 h-2 rounded-full', DOT_TONE[s])} aria-hidden />
            {t(`status.${s}`)}
          </li>
        ))}
      </ul>
      <p className="font-sans text-[12px] text-ink-muted">{t('mobileMonthHint')}</p>
    </div>
  )
}

export function StatusDot({ status, label, onClick }: { status: PostStatus; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn('h-2 w-2 rounded-full', DOT_TONE[status], FOCUS)}
    />
  )
}

/**
 * The empty days left in this week, said once and quietly: a white strip, not
 * the dark panel it replaces. It points at compose; nothing here drafts.
 */
export function GapsBanner({ count, days, onWrite }: { count: number; days: string; onWrite: () => void }) {
  const t = useTranslations('calendarPage.gaps')
  return (
    <div
      data-testid="calendar-gaps"
      className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 px-4 py-3 bg-white border border-rule rounded-[6px]"
    >
      <div className="flex items-start md:items-center gap-3 min-w-0 flex-1">
        <span className="w-6 h-6 shrink-0 rounded-[4px] bg-flame-tint flex items-center justify-center" aria-hidden>
          <CalendarPlus className="w-3.5 h-3.5 text-flame" />
        </span>
        <p className="min-w-0 font-sans text-[13px] leading-[1.5] text-ink-soft">
          <span className="font-semibold text-ink">{t('title', { count })}</span>
          <span className="hidden md:inline font-semibold text-ink">{`: ${days}.`}</span>{' '}
          <span className="block md:inline">
            <span className="md:hidden">{`${days}. `}</span>
            {t('hint', { count })}
          </span>
        </p>
      </div>
      <button type="button" onClick={onWrite} className={cn(flatButtonClass(), 'hidden md:inline-flex')}>
        <Plus className="w-3.5 h-3.5" aria-hidden />
        {t('cta')}
      </button>
      <button
        type="button"
        onClick={onWrite}
        className="md:hidden self-start ml-9 inline-flex items-center gap-1 font-sans text-[13px] font-medium text-ink"
      >
        {t('cta')}
        <ChevronRight className="w-3.5 h-3.5" aria-hidden />
      </button>
    </div>
  )
}
