'use client'

import React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  CircleCheck,
  CircleDashed,
  Clock,
  Copy,
  Ellipsis,
  Eye,
  FileText,
  Hourglass,
  MessageSquareText,
  Play,
  RotateCw,
  Send,
  Smartphone,
  Trash2,
  TriangleAlert,
  Video,
  type LucideIcon,
} from 'lucide-react'
import type { PlatformError, ScheduledPost, SocialAccount } from '@/types/database'
import { canDeletePost, cn } from '@/lib/utils'
import { waitingFor } from '@/lib/posts/our-side-failure'
import { accountLabel } from '@/lib/platforms/display-handle'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import { reportHandledError } from '@/lib/error-reporting'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { RowQuickActions, RowQuickMenu } from './quick-actions'
import { rowMenu } from '../shared/quick-actions'
import { SchedulePostModal } from '../dialogs/schedule-post-modal'
import { ReconnectBadge } from '../shared/reconnect-badge'
import { heldForApproval } from '../shared/approval'
import { isPostLimitRefusal, offerPostLimitUpgrade } from '../shared/post-limit-offer'
import { offerTikTokAudience, tiktokAudienceRefusal } from '../shared/tiktok-audience-offer'
import { sayAlreadyPublished } from '../shared/already-published-toast'
import { isAlreadyPublishedRefusal } from '@/lib/posts/already-published'
import { publishTargetOf, usePublishFollower } from '../use-publish-follower'
import { ApprovalPanel, useApproveAction, type ApprovalPanelMode } from '../shared/approval-panel'
import {
  getPlatformDisplayName,
  getPlatformLogo,
  getPostOverallStatus,
  isVideoUrl,
  type PostPlatformRow,
} from '../shared/table-utils'
import { firstLine, metricsOf, nextSort, type PostSort, type PostSortKey } from '../shared/post-sort'
import {
  formatWhen,
  goesOutAt,
  groupPlaces,
  missingMedia,
  needsReconnect,
  proposalOf,
  type GroupPlace,
  type ListEntry,
  type ListSection,
} from '../shared/post-sections'

export type PostRow = PostPlatformRow & {
  platformAccounts: Array<{ platform: string; account: SocialAccount | null }>
}

/**
 * Posts v3 (Pencil `jqMAq`, mobile `C6qBX`): one dense, flat row per account
 * post, modelled on PostHog's tables. Nothing expands. The versions of one
 * post are equal rows (Pencil `y25U0u`, variant G): the table's left edge runs
 * darker along them and no divider separates them, so a post on four networks
 * reads as one block without any of its rows owning the others.
 *
 * Desktop is a full-width grid that scrolls sideways before it squeezes the
 * post text; below `md` the same sections render as a two-line list.
 */
export function PostsTable({
  sections,
  now,
  loading,
  hideActions,
  selected,
  onSelect,
  onRowClick,
  onPreviewClick,
  onEditPost,
  onAddMedia,
  onDeletePost,
  onReusePost,
  onRefresh,
  canDecide,
  empty,
  sort,
  onSortChange,
}: {
  /** Built by `buildSections` and already limited to what is shown. */
  sections: Array<ListSection<PostRow>>
  /** Held by the caller so every row dates itself off one clock. */
  now: Date
  loading?: boolean
  /** A picker: no checkboxes, no row menu. */
  hideActions?: boolean
  /** Selected post ids; with `onSelect`, rows get a checkbox. */
  selected?: ReadonlySet<string>
  onSelect?: (postIds: string[], on: boolean) => void
  onRowClick?: (post: ScheduledPost) => void
  onPreviewClick?: (row: PostRow) => void
  onEditPost?: (post: ScheduledPost) => void
  /** The orange "add a video" box on a post its network refuses without media. */
  onAddMedia?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  /**
   * The viewer may approve or ask for changes on held posts (owner or admin,
   * on a plan with approvals). The route checks the same; this only decides
   * whether the actions are offered.
   */
  canDecide?: boolean
  /** Rendered in place of the rows when there are none and nothing is loading. */
  empty?: React.ReactNode
  /** The column the caller sorted by (`sortPostSections`); with `onSortChange` the headers sort. */
  sort?: PostSort | null
  onSortChange?: (sort: PostSort | null) => void
}) {
  const [previewMedia, setPreviewMedia] = React.useState<{ urls: string[]; index: number } | null>(null)
  const [postToSchedule, setPostToSchedule] = React.useState<ScheduledPost | null>(null)

  const selectable = !hideActions && !!onSelect && !!selected
  const shownIds = React.useMemo(
    () => sections.flatMap((s) => s.entries.map((e) => e.row.post.id)),
    [sections],
  )
  const allSelected = selectable && shownIds.length > 0 && shownIds.every((id) => selected!.has(id))
  // Every version of a post, lead first, so the lead row's quick actions act on all of them.
  const groups = React.useMemo(() => {
    const map = new Map<string, ScheduledPost[]>()
    for (const section of sections) {
      for (const e of section.all) {
        const list = map.get(e.groupKey)
        if (list) list.push(e.row.post)
        else map.set(e.groupKey, [e.row.post])
      }
    }
    return map
  }, [sections])

  const handlers: RowHandlers = {
    now,
    hideActions,
    selectable,
    selected,
    onSelect,
    onRowClick,
    onPreviewClick,
    onEditPost,
    onAddMedia,
    onDeletePost,
    onReusePost,
    onRefresh,
    canDecide,
    onSchedule: setPostToSchedule,
    groups,
    onOpenMedia: (urls: string[], index: number) => setPreviewMedia({ urls, index }),
  }

  return (
    <>
      {loading ? (
        <div className="bg-white border border-rule rounded-[6px] overflow-hidden">
          <RowSkeletons />
        </div>
      ) : sections.length === 0 ? (
        (empty ?? null)
      ) : (
        <>
          {/* Desktop: the ruled grid. It scrolls sideways below 980px, never up and down:
              overflow-x alone makes overflow-y auto too, and a stray pixel of height then
              gave the table its own vertical scrollbar that caught the wheel before the page. */}
          {/* The border is a ring laid over the rows, not a border around them: a
              scroller clips its content at its own border, and a post's darker
              edge (GroupEdgeMark) has to replace the table's edge, not sit beside it. */}
          <div className="hidden md:block relative isolate bg-white rounded-[6px] overflow-hidden">
            <div className="overflow-x-auto overflow-y-hidden">
              <div role="table" className="min-w-[980px]">
                <HeadRow
                  selectable={selectable}
                  allSelected={allSelected}
                  onToggleAll={() => onSelect?.(shownIds, !allSelected)}
                  sort={sort ?? null}
                  onSort={onSortChange ? (key) => onSortChange(nextSort(sort ?? null, key)) : undefined}
                />
                {sections.map((section) => {
                  const places = groupPlaces(section.entries)
                  return (
                    <div role="rowgroup" key={section.key}>
                      <SectionRow section={section} now={now} />
                      {section.entries.map((entry, i) => (
                        <DesktopRow key={entry.row.post.id} entry={entry} place={places[i]} {...handlers} />
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[6px] border border-rule" />
          </div>

          {/* Phone: the same sections as a two-line list (C6qBX). */}
          <div className="md:hidden isolate -mx-4 sm:-mx-6 border-b border-rule bg-white">
            {sections.map((section) => {
              const places = groupPlaces(section.entries)
              return (
                <div key={section.key}>
                  <SectionRow section={section} now={now} compact />
                  {section.entries.map((entry, i) => (
                    <MobileRow key={entry.row.post.id} entry={entry} place={places[i]} {...handlers} />
                  ))}
                </div>
              )
            })}
          </div>
        </>
      )}

      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.index}
          open
          onOpenChange={(open) => !open && setPreviewMedia(null)}
        />
      )}
      <SchedulePostModal
        post={postToSchedule}
        open={!!postToSchedule}
        onOpenChange={(open) => !open && setPostToSchedule(null)}
        onScheduleComplete={() => onRefresh?.()}
      />
    </>
  )
}

/* -------------------------------------------------------------------------- */

// Checkbox · Post · Account · Status · When · Media · Views · Likes · Comments · Shares · menu.
const GRID =
  'grid grid-cols-[32px_minmax(200px,1fr)_136px_170px_104px_64px_60px_52px_76px_56px_32px] items-center gap-x-2 px-3'
const HEAD = 'font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted'
const NUM = 'text-right font-mono text-[12px] tabular-nums'

function HeadRow({
  selectable,
  allSelected,
  onToggleAll,
  sort,
  onSort,
}: {
  selectable: boolean
  allSelected: boolean
  onToggleAll: () => void
  sort: PostSort | null
  onSort?: (key: PostSortKey) => void
}) {
  const t = useTranslations('posts.list')
  const head = (key: PostSortKey, right = false) => {
    const label = t(`columns.${key}`)
    const active = sort?.key === key
    const Arrow = sort?.dir === 'asc' ? ArrowUp : ArrowDown
    if (!onSort) {
      return <span role="columnheader" className={cn(HEAD, right && 'text-right')}>{label}</span>
    }
    return (
      <span
        role="columnheader"
        aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={cn('flex min-w-0', right && 'justify-end')}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className={cn(HEAD, 'inline-flex items-center gap-1 hover:text-ink transition-colors', active && 'text-ink')}
        >
          {label}
          {active && <Arrow className="w-3 h-3" aria-hidden />}
        </button>
      </span>
    )
  }
  return (
    <div role="row" className={cn(GRID, 'h-9 bg-band')}>
      <span role="columnheader" className="flex items-center">
        {selectable && (
          <RowCheckbox checked={allSelected} onChange={onToggleAll} label={t('selectAll')} />
        )}
      </span>
      {head('post')}
      {head('account')}
      {head('status')}
      {head('when')}
      <span role="columnheader" className={HEAD}>{t('columns.media')}</span>
      {head('views', true)}
      {head('likes', true)}
      {head('comments', true)}
      {head('shares', true)}
      <span role="columnheader" aria-hidden />
    </div>
  )
}

/** A thin, non-collapsible band: "TODAY · WED 11 NOV" and the count on the right. */
function SectionRow({ section, now, compact }: { section: ListSection<PostRow>; now: Date; compact?: boolean }) {
  const t = useTranslations('posts.list')
  const locale = useLocale()
  const label =
    section.key === 'today'
      ? t('sections.today', {
          date: now.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, ''),
        })
      : t(`sections.${section.key}`)
  const views =
    section.key === 'published'
      ? section.all.reduce((sum, e) => sum + (metricsOf(e.row.post)?.views ?? 0), 0)
      : null
  const number = new Intl.NumberFormat(locale)

  return (
    <div
      role="row"
      className={cn(
        'flex items-center justify-between gap-3 h-8 bg-band border-t border-rule',
        compact ? 'px-4 sm:px-6' : 'px-4',
      )}
    >
      <span role="cell" className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink-soft truncate">
        {label}
      </span>
      <span role="cell" className="font-mono text-[10.5px] text-ink-muted tabular-nums whitespace-nowrap">
        {compact ? section.total : t('sectionCount', { count: section.total })}
        {views !== null && views > 0 && <> · {t('sectionViews', { count: number.format(views) })}</>}
      </span>
    </div>
  )
}

function RowSkeletons() {
  return (
    <div aria-busy="true">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 h-9 px-4 border-b border-rule last:border-b-0">
          <Skeleton className="w-4 h-4 shrink-0" />
          <Skeleton className="h-3.5 flex-1 max-w-[360px]" />
          <Skeleton className="hidden md:block h-3.5 w-24" />
          <Skeleton className="hidden md:block h-3.5 w-24" />
        </div>
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

type RowHandlers = {
  now: Date
  hideActions?: boolean
  selectable: boolean
  selected?: ReadonlySet<string>
  onSelect?: (postIds: string[], on: boolean) => void
  onRowClick?: (post: ScheduledPost) => void
  onPreviewClick?: (row: PostRow) => void
  onEditPost?: (post: ScheduledPost) => void
  onAddMedia?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  canDecide?: boolean
  onSchedule: (post: ScheduledPost) => void
  onOpenMedia: (urls: string[], index: number) => void
  groups: ReadonlyMap<string, ScheduledPost[]>
}

/** The posts a row's quick actions run on: a lead's whole group, a version's own post. */
function quickActionProps(entry: ListEntry<PostRow>, handlers: RowHandlers) {
  const { row, version, groupKey } = entry
  const posts = version ? [row.post] : (handlers.groups.get(groupKey) ?? [row.post])
  return {
    posts: posts[0]?.id === row.post.id ? posts : [row.post, ...posts.filter((p) => p.id !== row.post.id)],
    platform: row.platformAccounts[0]?.platform ?? row.platform,
    account: row.platformAccounts[0]?.account ?? row.account,
    now: handlers.now,
    onEditPost: handlers.onEditPost,
    onReusePost: handlers.onReusePost,
    onDeletePost: handlers.onDeletePost,
    onRefresh: handlers.onRefresh,
  }
}

/**
 * The table's left edge, 2px and darker, along the rows of one post. It stops
 * 7px short at each end of the post, so two posts in a row show a 14px break.
 * A post on one account, or a version drawn away from its siblings, has none.
 * Above the table's border ring (z-10), so it replaces the edge it runs along.
 */
function GroupEdgeMark({ place }: { place: GroupPlace }) {
  if (place.edge === 'single') return null
  return (
    <span
      aria-hidden
      data-group-edge={place.edge}
      className={cn(
        'pointer-events-none absolute left-0 z-10 w-[2px] bg-ink-warm',
        // 6px under the first row's 1px divider: 7px from the row's own top.
        place.edge === 'first' ? 'top-[6px]' : 'top-0',
        place.edge === 'last' ? 'bottom-[7px]' : 'bottom-0',
      )}
    />
  )
}

/** A divider means "a new post": the rows inside one post have none between them. */
function startsPost(place: GroupPlace): boolean {
  return place.edge === 'single' || place.edge === 'first'
}

/** What a screen reader hears in place of the edge: "Version 2 of 4 of the same post". */
function VersionOf({ place }: { place: GroupPlace }) {
  const t = useTranslations('posts.list')
  if (place.edge === 'single') return null
  return <span className="sr-only">{t('versionOf', { index: place.index, count: place.size })}</span>
}

function DesktopRow({ entry, place, ...handlers }: RowHandlers & { entry: ListEntry<PostRow>; place: GroupPlace }) {
  const { now, hideActions, selectable, selected, onSelect, onRowClick, onOpenMedia, onAddMedia, onRefresh, canDecide } =
    handlers
  const t = useTranslations('posts.list')
  const locale = useLocale()
  const { row } = entry
  const { post } = row
  const platform = row.platformAccounts[0]?.platform ?? row.platform
  const account = row.platformAccounts[0]?.account ?? row.account
  const state = useRowState(row, now)
  const reconnect = needsReconnect(post, account)
  const metrics = metricsOf(post)
  const number = new Intl.NumberFormat(locale)

  // The note or the "time has passed" choice, open under this row.
  const [panel, setPanel] = React.useState<ApprovalPanelMode | null>(null)
  const reviewable = !!canDecide && !hideActions && getPostOverallStatus(post) === 'pending_approval'
  const { approve, busy } = useApproveAction(onRefresh, () => setPanel('time'))
  const isSelected = !!selected?.has(post.id)

  return (
    <>
      <div
        role="row"
        className={cn(
          GRID,
          'group/row relative h-9 transition-colors font-sans text-[13px]',
          startsPost(place) && 'border-t border-rule',
          state.kind === 'failed' ? 'bg-[#FDF3F1]' : isSelected && 'bg-flame-tint/40',
          onRowClick && 'cursor-pointer hover:bg-band/70',
        )}
        onClick={onRowClick ? () => onRowClick(post) : undefined}
      >
        <GroupEdgeMark place={place} />
        <span role="cell" className="flex items-center">
          {selectable && (
            <RowCheckbox checked={isSelected} onChange={() => onSelect?.([post.id], !isSelected)} label={t('selectRow')} />
          )}
        </span>

        <span role="cell" className="flex items-center gap-2 min-w-0">
          <VersionOf place={place} />
          <PlatformLogo platform={platform} />
          <span className="truncate text-ink" title={post.content.text || undefined}>
            {firstLine(post.content.text) || <span className="italic text-ink-muted">{t('noContent')}</span>}
          </span>
        </span>

        <span role="cell" className="truncate text-ink-soft">
          {(account && accountLabel(account)) || getPlatformDisplayName(platform)}
        </span>

        <span role="cell" className="min-w-0 flex items-center gap-1.5">
          <StatusLabel state={state} />
          {reconnect && <ReconnectBadge />}
        </span>

        <span role="cell" className="min-w-0">
          <WhenLabel post={post} now={now} />
        </span>

        <span role="cell">
          <MediaCell post={post} onOpen={onOpenMedia} onAddMedia={hideActions ? undefined : onAddMedia} />
        </span>

        {(['views', 'likes', 'comments', 'shares'] as const).map((key) => (
          <span role="cell" key={key} className={cn(NUM, metrics ? 'text-ink' : 'text-ink-faint')}>
            {metrics && metrics[key] !== null ? number.format(metrics[key]!) : '—'}
          </span>
        ))}

        <span role="cell" className="flex justify-end">
          {!hideActions && (
            <RowQuickActions
              {...quickActionProps(entry, handlers)}
              className="absolute right-11 top-1/2 -translate-y-1/2 hidden group-hover/row:flex group-focus-within/row:flex"
            />
          )}
          {!hideActions && (
            <RowActions
              row={row}
              {...handlers}
              review={
                reviewable
                  ? {
                      approve: () => approve(post),
                      requestChanges: () => setPanel('changes'),
                      approving: busy === 'approve',
                    }
                  : undefined
              }
            />
          )}
        </span>
      </div>
      {reviewable && panel && (
        <ApprovalPanel post={post} mode={panel} onClose={() => setPanel(null)} onDecided={onRefresh} />
      )}
    </>
  )
}

function MobileRow({ entry, place, ...handlers }: RowHandlers & { entry: ListEntry<PostRow>; place: GroupPlace }) {
  const { now, onRowClick, hideActions } = handlers
  const t = useTranslations('posts.list')
  const locale = useLocale()
  const { row } = entry
  const { post } = row
  const platform = row.platformAccounts[0]?.platform ?? row.platform
  const state = useRowState(row, now)
  const reconnect = needsReconnect(post, row.platformAccounts[0]?.account ?? row.account)
  const metrics = state.kind === 'published' ? metricsOf(post) : null

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onRowClick ? () => onRowClick(post) : undefined}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && onRowClick) {
          e.preventDefault()
          onRowClick(post)
        }
      }}
      className={cn(
        'relative flex items-center gap-3 min-h-[50px] py-2 px-4 sm:px-6',
        startsPost(place) && 'border-t border-rule',
        state.kind === 'failed' && 'bg-[#FDF3F1]',
      )}
    >
      <GroupEdgeMark place={place} />
      <VersionOf place={place} />
      <PlatformLogo platform={platform} size={18} />
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="truncate font-sans text-[14px] text-ink">
          {firstLine(post.content.text) || <span className="italic text-ink-muted">{t('noContent')}</span>}
        </span>
        <span className="flex items-center gap-1 min-w-0 font-sans text-[12px]">
          <StatusLabel state={state} small />
          {reconnect && <ReconnectBadge />}
          {metrics?.views != null && (
            <span className="shrink-0 text-ink-muted">· {t('inlineViews', { count: new Intl.NumberFormat(locale).format(metrics.views) })}</span>
          )}
        </span>
      </div>
      <WhenLabel post={post} now={now} compact className="shrink-0" />
      {!hideActions && <RowQuickMenu {...quickActionProps(entry, handlers)} />}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

type RowState = {
  kind: 'published' | 'failed' | 'waiting' | 'inTikTok' | 'unknown' | 'needsVideo' | 'needsMedia' | 'pendingApproval' | 'scheduled' | 'draft'
  label: string
  reason?: string
}

const STATE_LOOK: Record<RowState['kind'], { icon: LucideIcon; className: string; text: string }> = {
  published: { icon: CircleCheck, className: 'text-ok', text: 'text-ink' },
  failed: { icon: TriangleAlert, className: 'text-danger', text: 'text-danger' },
  // Stored failed, but held for a send at a known time (`waitingFor`).
  waiting: { icon: Hourglass, className: 'text-ink', text: 'text-ink' },
  // A TikTok video in the creator's TikTok app, for them to finish there: not published.
  inTikTok: { icon: Smartphone, className: 'text-flame', text: 'text-ink' },
  unknown: { icon: TriangleAlert, className: 'text-ink-muted', text: 'text-ink' },
  needsVideo: { icon: CircleDashed, className: 'text-flame', text: 'text-ink' },
  needsMedia: { icon: CircleDashed, className: 'text-flame', text: 'text-ink' },
  pendingApproval: { icon: Hourglass, className: 'text-ink', text: 'text-ink' },
  scheduled: { icon: CalendarClock, className: 'text-ink', text: 'text-ink' },
  draft: { icon: CircleDashed, className: 'text-ink-muted', text: 'text-ink-soft' },
}

/**
 * The When column. A scheduled or published time is plain ink. A draft's
 * proposed time is muted with the dashed rule the calendar gives a draft's
 * entry, because nothing is booked; one that passed is struck through. A
 * draft with no chosen time reads "No time yet".
 */
function WhenLabel({ post, now, compact, className }: { post: ScheduledPost; now: Date; compact?: boolean; className?: string }) {
  const t = useTranslations('posts.list')
  const locale = useLocale()
  const at = goesOutAt(post)
  const proposal = proposalOf(post, now)
  // The phone has room for the time only; the day is in the section header
  // for today and this week, and leads the time further out.
  const text = at
    ? compact
      ? formatWhen(at, now, locale, t('today')).replace(`${t('today')} `, '')
      : formatWhen(at, now, locale, t('today'))
    : t('noTime')
  return (
    <span
      className={cn(
        'font-mono text-[12px] whitespace-nowrap',
        !at && 'text-ink-muted',
        at && !proposal && 'text-ink',
        proposal && 'text-ink-muted border-b border-dashed border-ink-muted/60',
        proposal === 'passed' && 'line-through',
        className,
      )}
      title={proposal === 'passed' ? t('proposalPassedHint') : proposal ? t('proposedHint') : undefined}
    >
      {text}
    </span>
  )
}

function useRowState(row: PostRow, now: Date): RowState {
  const t = useTranslations('posts.list.state')
  const tList = useTranslations('posts.list')
  const locale = useLocale()
  const status = getPostOverallStatus(row.post)
  if (status === 'success') return { kind: 'published', label: t('published') }
  if (status === 'waiting_in_app') return { kind: 'inTikTok', label: t('inTikTok'), reason: t('inTikTokReason') }
  const waiting = status === 'failed' ? waitingFor(row.post as { status?: unknown; ourSideFailure?: unknown }, now.getTime()) : null
  if (waiting) {
    const time = formatWhen(waiting.until, now, locale, tList('today'))
    const reason = waiting.kind === 'linkedin_share_limit' ? t('waitingShareLimit', { time }) : t('waitingUntil', { time })
    return { kind: 'waiting', label: t('waiting'), reason }
  }
  if (status === 'failed') return { kind: 'failed', label: t('failed'), reason: failureReason(row, t('disconnected')) }
  if (status === 'unknown') return { kind: 'unknown', label: t('unknown') }
  const missing = missingMedia(row.post)
  if (missing === 'video') return { kind: 'needsVideo', label: t('needsVideo') }
  if (missing === 'media') return { kind: 'needsMedia', label: t('needsMedia') }
  if (status === 'pending_approval') return { kind: 'pendingApproval', label: t('pendingApproval') }
  if (status === 'scheduled') return { kind: 'scheduled', label: t('scheduled') }
  // A draft's chosen time is a proposal: the status says so, never "Scheduled".
  const proposal = proposalOf(row.post, now)
  if (proposal) return { kind: 'draft', label: t('draft'), reason: t(proposal === 'passed' ? 'proposalPassed' : 'proposed') }
  return { kind: 'draft', label: t('draft') }
}

function StatusLabel({ state, small }: { state: RowState; small?: boolean }) {
  const look = STATE_LOOK[state.kind]
  const Icon = look.icon
  const full = state.reason ? `${state.label} · ${state.reason}` : state.label
  return (
    <span className={cn('flex items-center gap-1.5 min-w-0', look.text)} title={full}>
      <Icon className={cn('shrink-0', small ? 'w-3 h-3' : 'w-3.5 h-3.5', look.className)} aria-hidden />
      <span className="truncate">{full}</span>
    </span>
  )
}

/**
 * The short reason a post failed: a disconnected account outranks whatever the
 * platform said, because it is the likelier cause and the one with a fix.
 */
function failureReason(row: PostRow, disconnected: string): string | undefined {
  const account = row.platformAccounts[0]?.account
  if (!account || account.isActive === false) return disconnected
  const entry = row.post.platformStatus?.[row.platform as keyof NonNullable<ScheduledPost['platformStatus']>]
  if (entry && typeof entry === 'object' && entry.status === 'failed') {
    const message = (entry as PlatformError).errorMessage
    if (message) return message
  }
  return row.post.errorMessage || undefined
}

/**
 * Views, likes, comments and shares on this post's own network, from the
 * metrics the 6h cron writes onto the post. Null until it is published and
 * measured.
 */

export function PlatformLogo({ platform, size = 16 }: { platform: string; size?: number }) {
  const logo = getPlatformLogo(platform)
  const name = getPlatformDisplayName(platform)
  if (!logo) {
    return (
      <span style={{ width: size, height: size }} className="shrink-0 inline-flex items-center justify-center font-mono text-[9px] text-ink-muted" title={name}>
        {name.slice(0, 1)}
      </span>
    )
  }
  return <Image src={logo} alt={name} title={name} width={size} height={size} className="shrink-0 object-contain" />
}

function RowCheckbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className="w-3.5 h-3.5 rounded-[3px] border-rule-strong accent-flame cursor-pointer"
    />
  )
}

/**
 * The first attachment at 26px, a play mark on a video, "+N" for the rest.
 * A post its network refuses without media gets the orange add box instead.
 */
function MediaCell({
  post,
  onOpen,
  onAddMedia,
}: {
  post: ScheduledPost
  onOpen: (urls: string[], index: number) => void
  onAddMedia?: (post: ScheduledPost) => void
}) {
  const t = useTranslations('posts.list')
  const urls = post.content.mediaUrls ?? []
  const url = urls[0]
  const [broken, setBroken] = React.useState(false)
  const missing = missingMedia(post)

  if (!url) {
    if (missing) {
      const label = missing === 'video' ? t('addVideo') : t('addMedia')
      return (
        <button
          type="button"
          disabled={!onAddMedia}
          onClick={(e) => {
            e.stopPropagation()
            onAddMedia?.(post)
          }}
          aria-label={label}
          title={label}
          className="w-[26px] h-[26px] inline-flex items-center justify-center rounded-[4px] border border-flame bg-flame-tint text-flame hover:bg-flame hover:text-ink transition-colors disabled:cursor-default"
        >
          <Video className="w-3.5 h-3.5" />
        </button>
      )
    }
    return <span className="font-mono text-[12px] text-ink-faint">—</span>
  }

  const video = isVideoUrl(url)
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(urls, 0)
        }}
        className="relative w-[26px] h-[26px] shrink-0 rounded-[4px] border border-rule bg-band overflow-hidden hover:border-ink transition-colors"
        aria-label={getPlatformDisplayName(post.platform ?? '')}
      >
        {broken ? (
          <FileText className="w-3 h-3 m-auto text-ink-faint" />
        ) : video ? (
          <video
            src={`${url}#t=0.1`}
            preload="metadata"
            muted
            playsInline
            className="w-full h-full object-cover pointer-events-none"
            onError={() => setBroken(true)}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" loading="lazy" className="w-full h-full object-cover" onError={() => setBroken(true)} />
        )}
        {video && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/25" aria-hidden>
            <Play className="w-2.5 h-2.5 text-white fill-white" />
          </span>
        )}
      </button>
      {urls.length > 1 && (
        <span className="font-mono text-[11px] text-ink-muted tabular-nums" title={t('moreMedia', { count: urls.length - 1 })}>
          +{urls.length - 1}
        </span>
      )}
    </span>
  )
}

/* -------------------------------------------------------------------------- */

/** Every action lives in the "…" menu, which stays visible on every row. */
function RowActions({
  row,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  onSchedule,
  review,
}: RowHandlers & {
  row: PostRow
  /** Approve and Request changes, on a held post the viewer may decide on. */
  review?: { approve: () => void; requestChanges: () => void; approving: boolean }
}) {
  const t = useTranslations('posts.table')
  const tList = useTranslations('posts.list')
  const tToasts = useTranslations('toasts.common')
  const tApproval = useTranslations('posts.approval')
  const tDetails = useTranslations('posts.details')
  const tAlreadyPublished = useTranslations('posts.alreadyPublished')
  const { user } = useAuth()
  const { post, platformAccounts } = row
  const followPublish = usePublishFollower(post.workspaceId)
  const [busy, setBusy] = React.useState<'postNow' | 'unschedule' | null>(null)

  const menu = rowMenu(post)
  const canSchedule = menu.schedule !== null
  const canPreview = platformAccounts.length > 0 && !!onPreviewClick
  const canPostNow = menu.postNow
  const canMoveToDraft = menu.moveToDraft
  const canRetry = menu.retry && !!onEditPost
  const canEdit = !!onEditPost && menu.edit
  const canReuse = !!onReusePost
  const canDelete = !!onDeletePost && canDeletePost(post)

  if (
    !review && !canSchedule && !canPreview && !canPostNow && !canMoveToDraft &&
    !canRetry && !canEdit && !canReuse && !canDelete
  ) {
    return null
  }

  const handleUnschedule = async () => {
    if (!user?.uid) return toast.error(tToasts('mustBeLoggedIn'))
    setBusy('unschedule')
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ postIds: [post.id], userId: user.uid }),
      })
      const data = await response.json()
      if (response.ok && data.success) {
        toast.success(tToasts('postUnscheduled'))
        onRefresh?.()
      } else {
        toast.error(data.error || tToasts('failedUnschedule'))
      }
    } catch (error) {
      reportHandledError(error, 'posts_table.unschedule')
      toast.error(tToasts('failedUnschedule'))
    } finally {
      setBusy(null)
    }
  }

  const handlePostNow = async () => {
    if (!user?.uid) return toast.error(tToasts('mustBeLoggedIn'))
    setBusy('postNow')
    try {
      // The server picks the time (a minute out on its clock), so a device
      // whose clock runs slow is not refused as scheduling in the past (#3526).
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          publishNow: true,
          status: post.status === 'draft' ? 'scheduled' : undefined,
          userId: user.uid,
        }),
      })
      const data = await response.json()
      if (response.ok && data.success) {
        // A workspace with approvals on holds it rather than sending it.
        if (heldForApproval(data)) {
          toast.success(tApproval('sentForApproval'), { description: tApproval('sentForApprovalDescription') })
        } else {
          // Followed to its outcome, which reads the list again when it lands (#3613).
          followPublish([publishTargetOf(post, platformAccounts[0]?.account ?? row.account)])
        }
        onRefresh?.()
      } else if (isAlreadyPublishedRefusal(data)) {
        // The list was showing a copy from before it went out.
        sayAlreadyPublished(tAlreadyPublished)
        onRefresh?.()
      } else if (isPostLimitRefusal(data)) {
        offerPostLimitUpgrade({
          message: data.error || tToasts('failedPostNow'),
          workspaceId: post.workspaceId,
          label: tDetails('postLimitUpgrade'),
        })
      } else if (tiktokAudienceRefusal(data, post.id)) {
        offerTikTokAudience({
          message: tDetails('tiktokAudience'),
          workspaceId: post.workspaceId,
          postId: post.id,
          label: tDetails('tiktokAudienceAction'),
        })
      } else {
        toast.error(data.error || tToasts('failedPostNow'))
      }
    } catch (error) {
      reportClientFailure(error, 'posts_table.post_now')
      toast.error(tToasts('failedPostNow'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex items-center justify-center w-6 h-6 rounded-[3px] text-ink-warm hover:text-ink hover:bg-band transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
          aria-label={tList('actions')}
        >
          <Ellipsis className="w-4 h-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {review && (
            <>
              <DropdownMenuItem onClick={review.approve} disabled={review.approving}>
                <Check />
                {review.approving ? tApproval('approving') : tApproval('approve')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={review.requestChanges}>
                <MessageSquareText />
                {tApproval('requestChanges')}
              </DropdownMenuItem>
            </>
          )}
          {canEdit && (
            <DropdownMenuItem onClick={() => onEditPost!(post)}>
              <FileText />
              {t('editPost')}
            </DropdownMenuItem>
          )}
          {canPreview && (
            <DropdownMenuItem onClick={() => onPreviewClick!(row)}>
              <Eye />
              {t('previewPost')}
            </DropdownMenuItem>
          )}
          {canSchedule && (
            <DropdownMenuItem onClick={() => onSchedule(post)}>
              <Clock />
              {menu.schedule === 'reschedule' ? t('reschedule') : t('schedulePost')}
            </DropdownMenuItem>
          )}
          {canPostNow && (
            <DropdownMenuItem onClick={handlePostNow} disabled={busy === 'postNow'}>
              <Send />
              {busy === 'postNow' ? t('postingNow') : t('postNow')}
            </DropdownMenuItem>
          )}
          {canMoveToDraft && (
            <DropdownMenuItem onClick={handleUnschedule} disabled={busy === 'unschedule'}>
              <FileText />
              {busy === 'unschedule' ? t('movingToDraft') : t('moveToDraft')}
            </DropdownMenuItem>
          )}
          {canRetry && (
            <DropdownMenuItem onClick={() => onEditPost!(post)}>
              <RotateCw />
              {t('retryEditPost')}
            </DropdownMenuItem>
          )}
          {canReuse && (
            <DropdownMenuItem onClick={() => onReusePost!(post)}>
              <Copy />
              {t('reusePost')}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem onClick={() => onDeletePost!(post)} variant="destructive">
              <Trash2 />
              {t('deletePost')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
