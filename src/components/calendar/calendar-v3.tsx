'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import {
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Hourglass,
  List,
  Move,
  Plus,
  RefreshCw,
  Smartphone,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import type { ScheduledPost } from '@/types/database'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
import { STATUS_TONE, type FilterableStatus } from '@/components/calendar/calendar-status'
import { ReconnectBadge } from '@/components/posts/shared/reconnect-badge'

/**
 * Calendar v3 ("WS · Calendar v3" in antwork.pen, frames mDkvy, A3AQxr, W4NCR,
 * kTrDN, 2026-11-11): the pieces the page lays out. Every entry carries its
 * status colour (`STATUS_TONE`, calendar-status.ts): a light tint and a strong
 * left edge, scheduled blue, draft grey, published green, failed red, to
 * approve orange, plus the Posts v3 icon. A draft with a tentative date also
 * keeps its dashed outline and small "Draft" label: on the plan, not on its way.
 */

export type PostStatus = 'scheduled' | 'published' | 'failed' | 'pending_approval' | 'waiting_in_app' | 'draft' | 'unknown'
export type CalendarView = 'month' | 'week' | 'list'

const CALENDAR_VIEWS: readonly CalendarView[] = ['month', 'week', 'list'] as const
const VIEW_ICON: Record<CalendarView, LucideIcon> = { month: CalendarDays, week: CalendarRange, list: List }

const STATUS_ICON: Record<PostStatus, { icon: LucideIcon; iconClass: string }> = {
  scheduled: { icon: CalendarClock, iconClass: 'text-info' },
  published: { icon: CircleCheck, iconClass: 'text-ok' },
  failed: { icon: TriangleAlert, iconClass: 'text-danger' },
  pending_approval: { icon: Hourglass, iconClass: 'text-flame' },
  waiting_in_app: { icon: Smartphone, iconClass: 'text-flame' },
  draft: { icon: CircleDashed, iconClass: 'text-ink-muted' },
  unknown: { icon: TriangleAlert, iconClass: 'text-ink-muted' },
}

/** The caption's ink: full for what is on its way or needs someone, soft for the rest. */
const CAPTION: Record<PostStatus, string> = {
  scheduled: 'text-ink',
  failed: 'text-ink',
  pending_approval: 'text-ink',
  waiting_in_app: 'text-ink',
  published: 'text-ink-soft',
  draft: 'text-ink-soft',
  unknown: 'text-ink-soft',
}

/**
 * An entry's box in its status colour: the tint, a 3px left edge, and for a
 * draft the dashed outline that says its date is only a proposal.
 */
export function entryToneClass(status: PostStatus): string {
  const tone = STATUS_TONE[status]
  return cn(
    'border border-l-[3px]',
    tone.tint,
    tone.edge,
    status === 'draft' ? 'border-dashed border-y-ink-muted/50 border-r-ink-muted/50' : 'border-y-transparent border-r-transparent',
    'hover:brightness-[0.98]',
  )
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

/** The small "Draft" label a tentative entry carries instead of a status icon. */
export function DraftLabel() {
  const t = useTranslations('calendarPage')
  return (
    <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-muted" title={t('draftHint')}>
      {t('status.draft')}
    </span>
  )
}

/** The status mark on an entry's first line: none for scheduled, a label for a draft. */
function EntryMark({ status }: { status: PostStatus }) {
  if (status === 'scheduled') return null
  if (status === 'draft') return <DraftLabel />
  return <StatusIcon status={status} className="w-3 h-3" />
}

export function StatusIcon({ status, className }: { status: PostStatus; className?: string }) {
  const t = useTranslations('calendarPage')
  const look = STATUS_ICON[status]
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
  /** Scheduled on an account that needs reconnecting (any version, for a group): the red badge. */
  reconnect?: boolean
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
  reconnect,
  onOpen,
  onDragStart,
  onDragEnd,
  variant,
}: EntryProps & { variant: 'month' | 'card' }) {
  const t = useTranslations('calendarPage')
  const tone = STATUS_TONE[status]
  const caption = post.content?.text?.trim() || ''
  const card = variant === 'card'
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      aria-expanded={count != null ? !!expanded : undefined}
      className={cn(
        'w-full flex flex-col text-left transition-colors',
        card ? 'gap-1 px-2 py-1.5 rounded-[6px]' : 'gap-0.5 px-1.5 py-1 rounded-[4px]',
        entryToneClass(status),
        dimmed ? 'opacity-40 cursor-grabbing' : 'cursor-pointer',
        FOCUS,
      )}
    >
      <span className="w-full flex items-center gap-1.5 min-w-0">
        <span className={cn('shrink-0 font-mono text-[10.5px] tabular-nums', tone.text)}>
          {clockTime(post.scheduledFor)}
        </span>
        <Logos platforms={platforms} count={count} />
        <span className="flex-1" />
        {reconnect && <ReconnectBadge />}
        <EntryMark status={status} />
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
          CAPTION[status],
        )}
      >
        {caption || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
      </span>
    </button>
  )
}

/** One version of an opened post: a single line under its lead entry. */
export function VersionLine({ post, status, platform, draggable, dimmed, reconnect, onOpen, onDragStart, onDragEnd }: Omit<EntryProps, 'platforms' | 'count' | 'expanded'> & { platform: string }) {
  const t = useTranslations('calendarPage')
  const tone = STATUS_TONE[status]
  const caption = post.content?.text?.trim() || ''
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      className={cn(
        'w-full flex items-center gap-1.5 px-1.5 py-1 rounded-[4px] text-left transition-colors min-w-0',
        entryToneClass(status),
        dimmed ? 'opacity-40 cursor-grabbing' : 'cursor-pointer',
        FOCUS,
      )}
    >
      <span className={cn('shrink-0 font-mono text-[10.5px] tabular-nums', tone.text)}>{clockTime(post.scheduledFor)}</span>
      <Logo platform={platform} size={11} />
      <span className="flex-1 min-w-0 truncate font-sans text-[11.5px] text-ink-soft">
        {caption || t('noCaption')}
      </span>
      {reconnect && <ReconnectBadge />}
      <EntryMark status={status} />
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
  reconnect,
  onOpen,
}: Pick<EntryProps, 'post' | 'status' | 'platforms' | 'count' | 'expanded' | 'reconnect' | 'onOpen'> & { nested?: boolean }) {
  const t = useTranslations('calendarPage')
  const tone = STATUS_TONE[status]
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
        'border-l-[3px]',
        tone.tint,
        tone.edge,
        status === 'draft' && 'border-dashed',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40',
      )}
    >
      <Logo platform={lead ?? ''} size={nested ? 16 : 18} />
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className={cn('truncate font-sans', nested ? 'text-[13px] text-ink-soft' : cn('text-[14px] font-medium', status === 'draft' ? 'text-ink-soft' : 'text-ink'))}>
          {title || <em className="not-italic text-ink-faint">{t('noCaption')}</em>}
        </span>
        <span className={cn('flex items-center gap-1.5 font-sans text-[12px]', status === 'failed' || status === 'scheduled' ? tone.text : 'text-ink-soft')}>
          <StatusIcon status={status} className="w-3 h-3" />
          {t(`status.${status}`)}
          {reconnect && <ReconnectBadge className="ml-1" />}
          {count != null && rest.length > 0 && (
            <span className="ml-1">
              <Logos platforms={rest} count={count - 1} size={12} />
            </span>
          )}
        </span>
      </span>
      <span className={cn('shrink-0 font-mono text-[12px] tabular-nums', status === 'failed' || status === 'scheduled' || status === 'pending_approval' ? tone.text : 'text-ink')}>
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
    <span className="inline-flex items-center justify-center min-w-[22px] h-[18px] px-1.5 rounded-[4px] bg-flame font-mono text-[11px] font-medium text-ink tabular-nums">
      {children}
    </span>
  )
}

/**
 * Whether a click on a month cell landed on the day itself rather than on
 * something inside it with its own job (an entry, "+N more", "+ post"). A
 * click from a portal (a hover preview) bubbles through React but sits
 * outside the cell in the DOM, so it is not the day's either.
 */
export function isBlankDayClick(target: EventTarget | null, cell: Element): boolean {
  if (!(target instanceof Element) || !cell.contains(target)) return false
  const control = target.closest('button, a, input, select, textarea, [role="button"], [draggable="true"]')
  return !control || !cell.contains(control)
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

/**
 * The calendar's one legend: a swatch per status that is also its switch.
 * A click shows or hides that status's posts (a view filter only; the page
 * keeps the choice per user). An entry that is off reads off: faded and
 * struck. `counts` are the period's posts per status, shown or not.
 */
export function StatusLegend({
  statuses,
  hidden,
  counts,
  onToggle,
  showEmpty = false,
  className,
}: {
  statuses: readonly FilterableStatus[]
  hidden: readonly FilterableStatus[]
  counts?: Partial<Record<PostStatus, number>>
  onToggle: (status: FilterableStatus) => void
  showEmpty?: boolean
  className?: string
}) {
  const t = useTranslations('calendarPage')
  return (
    <ul
      aria-label={t('legend.label')}
      className={cn('flex flex-wrap items-center gap-x-1 gap-y-1 font-sans text-[12px] text-ink-soft', className)}
    >
      {statuses.map((status) => {
        const shown = !hidden.includes(status)
        const label = t(`status.${status}`)
        const count = counts?.[status] ?? 0
        return (
          <li key={status}>
            <button
              type="button"
              onClick={() => onToggle(status)}
              aria-pressed={shown}
              aria-label={t('legend.toggle', { status: label, count })}
              data-status={status}
              className={cn(
                'inline-flex items-center gap-1.5 h-6 px-2 rounded-[4px] whitespace-nowrap transition-colors hover:bg-band',
                shown ? 'text-ink' : 'text-ink-faint line-through opacity-60',
                FOCUS,
              )}
            >
              <span className={cn('w-2 h-2 rounded-full shrink-0', STATUS_TONE[status].dot)} aria-hidden />
              {label}
              {counts && (
                <span className="font-mono text-[10.5px] text-ink-muted tabular-nums" aria-hidden>
                  {count}
                </span>
              )}
            </button>
          </li>
        )
      })}
      {showEmpty && (
        <li className="flex items-center gap-1.5 px-2 whitespace-nowrap">
          <Plus className="w-3 h-3 text-flame" aria-hidden />
          {t('legend.empty')}
        </li>
      )}
    </ul>
  )
}

export function StatusDot({ status, label, onClick }: { status: PostStatus; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn('h-2 w-2 rounded-full', STATUS_TONE[status].dot, FOCUS)}
    />
  )
}

