'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  Bot,
  CalendarPlus,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Film,
  Heart,
  Layers,
  MessageCircle,
  MessageSquareText,
  Monitor,
  MoreVertical,
  Paperclip,
  Pencil,
  RotateCw,
  Send,
  Trash2,
} from 'lucide-react'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { canDeletePost, cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { reportClientFailure } from '@/lib/client-failure'
import { reportHandledError } from '@/lib/error-reporting'
import { StatusChip, type PostStatus } from '@/components/ui/app-surface'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { SchedulePostModal } from '../dialogs/schedule-post-modal'
import { heldForApproval } from '../shared/approval'
import { ApprovalPanel, useApproveAction, type ApprovalPanelMode } from '../shared/approval-panel'
import {
  formatMetricNumber,
  getAggregatedMetrics,
  getPlatformDisplayName,
  getPostOverallStatus,
  getPublishedLink,
  isVideoUrl,
  madeByOf,
  type PostPlatformRow,
} from '../shared/table-utils'
import {
  daysUntil,
  hasDate,
  showsRelativeTime,
  type PostCluster,
  type PostGroupKey,
} from '../shared/post-groups'
import { PlatformAvatar } from './platform-avatar'
import { COLUMN_HEAD, GROUP_LABEL } from '@/components/ui/text-styles'
import { useWorkspaceMemberNames } from '@/hooks/use-workspace-member-names'

export type PostRow = PostPlatformRow & {
  platformAccounts: Array<{ platform: string; account: SocialAccount | null }>
}

/**
 * Post, when, state, how it did, what you can do about it.
 *
 * Content stays the widest column because it is the one people scan, now led
 * by the post's own image so a row is recognised before it is read. The
 * performance column is back in a narrow form: the old one duplicated the
 * analytics page, this one is three numbers for posts that went out, so you can
 * tell which ones landed without leaving the list. Failed posts are not a group
 * here at all: the page lifts them into `AttentionPanel`, which says why.
 */
export function PostsTable({
  clusters,
  now,
  loading,
  hideActions,
  onRowClick,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  canDecide,
  empty,
}: {
  /** Already filtered, ordered by `clusterRows`, and sliced to the page. */
  clusters: Array<PostCluster<PostRow>>
  /** Held by the caller so every row on a page dates itself off one clock. */
  now: Date
  loading?: boolean
  hideActions?: boolean
  onRowClick?: (post: ScheduledPost) => void
  onPreviewClick?: (row: PostRow, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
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
}) {
  const [previewMedia, setPreviewMedia] = React.useState<{ urls: string[]; index: number } | null>(null)
  const [postToSchedule, setPostToSchedule] = React.useState<ScheduledPost | null>(null)

  // Group boundaries are derived from the page's own rows, so the count beside
  // a heading is the number of rows under it — countable by the reader, unlike
  // a whole-collection total sitting above a partial page.
  const sections = React.useMemo(() => {
    const out: Array<{ key: PostGroupKey; clusters: Array<PostCluster<PostRow>> }> = []
    for (const cluster of clusters) {
      const last = out[out.length - 1]
      if (last && last.key === cluster.group) last.clusters.push(cluster)
      else out.push({ key: cluster.group, clusters: [cluster] })
    }
    return out
  }, [clusters])

  const rowProps = {
    now,
    hideActions,
    onRowClick,
    onPreviewClick,
    onEditPost,
    onDeletePost,
    onReusePost,
    onRefresh,
    canDecide,
    onSchedule: setPostToSchedule,
    onOpenMedia: (urls: string[], index: number) => setPreviewMedia({ urls, index }),
  }

  return (
    <>
      {loading ? (
        <div className="bg-white border border-rule rounded-[4px]">
          <ColumnHead />
          <RowSkeletons />
        </div>
      ) : clusters.length === 0 ? (
        empty ?? null
      ) : (
        // One ruled table, the landing's product shot at app scale: a band
        // header of mono labels, then each lifecycle group as a band row
        // inside the same frame rather than a separate card per group.
        <div className="bg-white border border-rule rounded-[4px]">
          <ColumnHead />
          {sections.map((section) => (
            <section
              key={section.key}
              aria-labelledby={`group-${section.key}`}
              className="border-t border-rule first-of-type:border-t-0"
            >
              <GroupHeading group={section.key} count={section.clusters.length} />
              <div className="divide-y divide-rule">
                {section.clusters.map((cluster) =>
                  cluster.rows.length > 1 ? (
                    <CampaignRow key={cluster.key} cluster={cluster} {...rowProps} />
                  ) : (
                    <Row key={cluster.key} row={cluster.lead} group={section.key} {...rowProps} />
                  ),
                )}
              </div>
            </section>
          ))}
        </div>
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

const HEAD_LABEL = COLUMN_HEAD
// Shared by the head, the rows and the skeletons, so the columns line up.
// Account gets a column of its own from `xl`, Made by and Performance from
// `2xl`; narrower, they ride under the post text. The breakpoints are the
// viewport's, and the app sidebar takes ~220px of it: with all six fixed
// columns (814px) on from `lg`/`xl`, a 1280px window left the post text about
// 40px wide (prd, 2026-10-24). These thresholds keep it near 300px.
const COL = {
  when: 'sm:w-[200px] shrink-0',
  account: 'hidden xl:flex xl:w-[180px] shrink-0 min-w-0',
  madeBy: 'hidden 2xl:flex 2xl:w-[104px] shrink-0',
  state: 'sm:w-[116px] shrink-0',
  perf: 'hidden 2xl:flex 2xl:w-[150px] shrink-0',
  actions: 'w-[64px] shrink-0',
}

function ColumnHead() {
  const t = useTranslations('posts.table')
  return (
    <div className="hidden sm:flex items-center gap-4 px-4 py-2.5 bg-band border-b border-rule rounded-t-[4px] sticky top-0 z-10">
      <span className={cn(HEAD_LABEL, COL.when)}>{t('when')}</span>
      <span className={cn(HEAD_LABEL, COL.account)}>{t('account')}</span>
      <span className={cn(HEAD_LABEL, 'flex-1')}>{t('post')}</span>
      <span className={cn(HEAD_LABEL, COL.madeBy)}>{t('madeBy')}</span>
      <span className={cn(HEAD_LABEL, COL.state)}>{t('state')}</span>
      <span className={cn(HEAD_LABEL, COL.perf)}>{t('performance')}</span>
      <span className={COL.actions} aria-hidden />
    </div>
  )
}

function GroupHeading({ group, count }: { group: PostGroupKey; count: number }) {
  const t = useTranslations('posts.groups')
  return (
    <div className="flex items-center gap-3 px-4 py-2 bg-band/60 border-b border-rule">
      <h2 id={`group-${group}`} className={GROUP_LABEL}>
        {t(group)} <span className="font-normal text-ink-muted tabular-nums">· {count}</span>
      </h2>
      {group === 'drafts' && (
        <span className="font-sans text-[12px] text-ink-muted">{t('noDateSet')}</span>
      )}
    </div>
  )
}

function RowSkeletons() {
  return (
    <div aria-busy="true" className="divide-y divide-rule">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          <div className={cn(COL.when, 'hidden sm:flex flex-col gap-1.5')}>
            <Skeleton className="h-3.5 w-20" />
          </div>
          <div className={COL.account}>
            <Skeleton className="h-3.5 w-28" />
          </div>
          <div className="flex-1 flex items-center gap-3">
            <Skeleton className="w-10 h-10 shrink-0" />
            <Skeleton className="h-4 w-full max-w-[420px]" />
          </div>
          <div className={COL.madeBy}>
            <Skeleton className="h-3.5 w-16" />
          </div>
          <Skeleton className="hidden sm:block h-6 w-[92px] shrink-0 sm:mr-[84px]" />
        </div>
      ))}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

const CHIP_STATUS: Record<string, PostStatus> = {
  success: 'published',
  scheduled: 'scheduled',
  draft: 'draft',
  failed: 'failed',
  pending_approval: 'pending_approval',
  unknown: 'unknown',
}

type RowHandlers = {
  now: Date
  hideActions?: boolean
  onRowClick?: (post: ScheduledPost) => void
  onPreviewClick?: (row: PostRow, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  canDecide?: boolean
  onSchedule: (post: ScheduledPost) => void
  onOpenMedia: (urls: string[], index: number) => void
}

function Row({
  row,
  group,
  nested,
  ...handlers
}: RowHandlers & {
  row: PostRow
  group: PostGroupKey
  /** Rendered underneath an expanded campaign, on the campaign's rail. */
  nested?: boolean
}) {
  const { now, hideActions, onRowClick, onEditPost, onReusePost, onSchedule, onOpenMedia, onRefresh, canDecide } = handlers
  const t = useTranslations('posts.table')
  const tStatus = useTranslations('posts.status')
  const { post, platformAccounts } = row
  const status = getPostOverallStatus(post)
  const first = platformAccounts[0] ?? null
  // The note or the "time has passed" choice, open under this row.
  const [panel, setPanel] = React.useState<ApprovalPanelMode | null>(null)
  const reviewable = !!canDecide && !hideActions && status === 'pending_approval'
  const { approve, busy } = useApproveAction(onRefresh, () => setPanel('time'))

  return (
    <>
      <div
        className={cn(
          'group flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 px-4 py-3 transition-colors',
          onRowClick && 'cursor-pointer hover:bg-band/60',
          // The rail is what tells the eye these rows belong to the campaign
          // row above them.
          nested && 'border-l-2 border-l-flame/60 bg-band/30'
        )}
        onClick={onRowClick ? () => onRowClick(post) : undefined}
      >
        {/* First in the DOM so a phone reads the post before its metadata; the
            `sm:order-*` classes put it back in its column on wide screens. */}
        <div className="flex-1 min-w-0 flex items-center gap-3 sm:order-3">
          <Thumb post={post} onOpen={onOpenMedia} />
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <PostText post={post} />
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 empty:hidden">
              {first && (
                <span className="xl:hidden inline-flex min-w-0">
                  <AccountMark platform={first.platform} account={first.account} />
                </span>
              )}
              <span className="2xl:hidden inline-flex">
                <MadeBy post={post} compact />
              </span>
              <MediaCount post={post} onOpen={onOpenMedia} />
              <PublishedLink post={post} first={first} />
            </div>
          </div>
        </div>

        {/* `sm:contents` dissolves this wrapper at the breakpoint, so the
            remaining cells become columns on wide screens and share one line
            under the content on narrow ones. */}
        <div className="flex items-center justify-between gap-3 sm:contents">
          <When
            post={post}
            group={group}
            now={now}
            onSchedule={hideActions ? undefined : onSchedule}
            className="sm:order-1"
          />

          <div className={cn(COL.account, 'sm:order-2')}>
            {first && <AccountMark platform={first.platform} account={first.account} />}
          </div>

          <div className={cn(COL.madeBy, 'sm:order-4')}>
            <MadeBy post={post} />
          </div>

          <div className={cn(COL.state, 'sm:order-5')}>
            <StatusChip status={CHIP_STATUS[status] ?? 'draft'} label={tStatus(status)} />
          </div>

          <Performance post={post} />

          <div className={cn(COL.actions, 'sm:order-7 flex items-center justify-end gap-1')}>
            {!hideActions && (
              <>
                {reviewable ? (
                  <ApproveQuick onApprove={() => approve(post)} busy={busy === 'approve'} />
                ) : (
                  <QuickActions post={post} onEditPost={onEditPost} onReusePost={onReusePost} label={t} />
                )}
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
              </>
            )}
          </div>
        </div>
      </div>
      {reviewable && panel && (
        <ApprovalPanel
          post={post}
          mode={panel}
          onClose={() => setPanel(null)}
          onDecided={onRefresh}
        />
      )}
    </>
  )
}

/** Approve, one click away on a held post, where Edit sits on the others. */
function ApproveQuick({ onApprove, busy }: { onApprove: () => void; busy: boolean }) {
  const t = useTranslations('posts.approval')
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onApprove()
      }}
      disabled={busy}
      aria-label={t('approve')}
      title={t('approve')}
      className="hidden lg:inline-flex items-center justify-center w-[26px] h-[26px] rounded-[4px] border border-flame bg-flame-tint text-flame hover:bg-flame hover:text-white transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
    >
      <Check className="w-3.5 h-3.5" />
    </button>
  )
}

/**
 * A fan-out, collapsed into one entry.
 *
 * The four posts underneath are four real documents and every one of them
 * keeps its own actions. What this row removes is the reading cost: four
 * lines with the same timestamp and the same opening sentence, differing only
 * in an account mark at the far right.
 *
 * Clicking the row expands rather than opening a post. Which of the four a
 * campaign row would open is not a question with an answer, and guessing at
 * the lead is the kind of thing that quietly edits the wrong one.
 */
function CampaignRow({ cluster, ...handlers }: RowHandlers & { cluster: PostCluster<PostRow> }) {
  const { now, onOpenMedia } = handlers
  const t = useTranslations('posts.table')
  const tStatus = useTranslations('posts.status')
  const [open, setOpen] = React.useState(false)
  const { lead, rows, group } = cluster

  const statuses = rows.map((r) => getPostOverallStatus(r.post))
  const headline = MIXED_ORDER.find((s) => statuses.includes(s)) ?? 'draft'
  const uniform = new Set(statuses).size === 1
  const settled = statuses.filter((s) => s === headline).length

  // Whether the copy was tailored per account or sent as one shared body. It
  // is the difference between one post on four networks and four posts, and
  // it is invisible unless the collapsed row says so.
  const tailored = new Set(rows.map((r) => r.post.content.text)).size > 1

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen((o) => !o)
          }
        }}
        className={cn(
          'flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 px-4 py-3 bg-band/60',
          'transition-colors cursor-pointer hover:bg-band',
          open && 'bg-band'
        )}
      >
        <div className="flex-1 min-w-0 flex items-center gap-3 sm:order-3">
          <Thumb post={lead.post} onOpen={onOpenMedia} />
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <span className="flex items-center gap-2 min-w-0">
              <Layers className="w-3.5 h-3.5 shrink-0 text-flame" aria-hidden />
              <span className="font-sans text-[13px] font-semibold text-ink shrink-0">{t('campaign')}</span>
              <span className="font-mono text-[11px] text-ink-muted whitespace-nowrap">
                {t('campaignAccounts', { count: rows.length })}
              </span>
              {tailored && <Tag>{t('campaignTailored')}</Tag>}
            </span>
            <PostText post={lead.post} lines={1} />
            <div className="xl:hidden flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <AccountStack rows={rows} />
              <MediaCount post={lead.post} onOpen={onOpenMedia} />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 sm:contents">
          <When post={lead.post} group={group} now={now} className="sm:order-1" />

          <div className={cn(COL.account, 'sm:order-2 items-center gap-2')}>
            <AccountStack rows={rows} />
            <MediaCount post={lead.post} onOpen={onOpenMedia} />
          </div>

          <div className={cn(COL.madeBy, 'sm:order-4')}>
            {new Set(rows.map((r) => r.post.createdVia)).size === 1 && <MadeBy post={lead.post} />}
          </div>

          <div className={cn(COL.state, 'sm:order-5 flex flex-col items-start gap-1')}>
            <StatusChip status={CHIP_STATUS[headline] ?? 'draft'} label={tStatus(headline)} />
            {!uniform && (
              <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                {t('campaignMixed', { count: settled, total: rows.length })}
              </span>
            )}
          </div>

          <CampaignPerformance rows={rows} />

          <div className={cn(COL.actions, 'sm:order-7 flex justify-end')}>
            <ChevronDown
              className={cn('w-4 h-4 text-ink-muted transition-transform', open && 'rotate-180')}
              aria-hidden
            />
          </div>
        </div>
      </div>

      {open &&
        rows.map((row) => (
          <Row key={row.post.id} row={row} group={group} nested {...handlers} />
        ))}
    </>
  )
}

/**
 * Who wrote the post: the user's agent over MCP, the web composer, or the
 * REST API. Read from `createdVia`, which names the surface and not the
 * client, so "Agent" is as specific as this can honestly get. Posts from
 * before the field existed show a dash.
 */
function MadeBy({ post, compact }: { post: ScheduledPost; compact?: boolean }) {
  const t = useTranslations('posts.madeBy')
  const via = madeByOf(post)
  // In a shared workspace, also who: the member who wrote it.
  const names = useWorkspaceMemberNames()
  const author = names && post.createdBy ? names[post.createdBy] : undefined
  if (!via) {
    return compact ? null : (
      <span className="font-mono text-[11px] text-[#C9C2B7]" aria-hidden>—</span>
    )
  }
  const Icon = via === 'agent' ? Bot : via === 'api' ? Code2 : Monitor
  const line = (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        compact ? 'font-mono text-[11px] text-ink-muted' : 'font-sans text-[13px] text-ink'
      )}
    >
      <Icon
        className={cn('shrink-0', compact ? 'w-3 h-3' : 'w-3.5 h-3.5', via === 'agent' ? 'text-flame' : 'text-[#8C857D]')}
        aria-hidden
      />
      {t(via)}
      {author && compact && <span className="truncate"> · {author}</span>}
    </span>
  )
  // The column is narrow, so the member's name goes on its own line.
  return author && !compact ? (
    <span className="flex flex-col min-w-0">
      {line}
      <span className="font-sans text-[12px] text-ink-muted truncate">{author}</span>
    </span>
  ) : (
    line
  )
}

/**
 * Which state speaks for a campaign whose posts disagree.
 *
 * Most urgent first, so one failure out of four is what the row reports. The
 * count beside it says how many share that state, because "failed" alone
 * would read as all four.
 */
const MIXED_ORDER = ['failed', 'unknown', 'pending_approval', 'scheduled', 'draft', 'success'] as const

function PostText({ post, lines = 2 }: { post: ScheduledPost; lines?: 1 | 2 }) {
  const t = useTranslations('posts.table')
  return (
    <p
      className={cn(
        'font-sans text-[14px] leading-[21px] text-ink break-words',
        lines === 1 ? 'line-clamp-1' : 'line-clamp-2'
      )}
    >
      {post.content.text || <span className="italic text-ink-muted">{t('noContent')}</span>}
    </p>
  )
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-mono text-[10px] text-ink-muted px-1.5 py-[3px] bg-band rounded-[3px]">
      {children}
    </span>
  )
}

/**
 * The post's first attachment, or a quiet text mark when it has none.
 *
 * A video shows its own first frame (`preload="metadata"` fetches only what
 * that needs), which is what makes it recognisable; a generic film icon would
 * make every video row look the same.
 */
function Thumb({ post, onOpen }: { post: ScheduledPost; onOpen: (urls: string[], index: number) => void }) {
  const t = useTranslations('posts.table')
  const urls = post.content.mediaUrls ?? []
  const url = urls[0]
  const [broken, setBroken] = React.useState(false)
  const box = 'w-10 h-10 shrink-0 rounded-[4px] border border-rule bg-band overflow-hidden flex items-center justify-center'

  if (!url || broken) {
    return (
      <span className={box} aria-hidden>
        {url ? <Film className="w-4 h-4 text-[#8C857D]" /> : <FileText className="w-4 h-4 text-[#B5AEA4]" />}
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onOpen(urls, 0)
      }}
      aria-label={t('mediaCount', { count: urls.length })}
      className={cn(box, 'hover:border-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40')}
    >
      {isVideoUrl(url) ? (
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
        <img
          src={url}
          alt=""
          loading="lazy"
          className="w-full h-full object-cover"
          onError={() => setBroken(true)}
        />
      )}
    </button>
  )
}

/** Only worth a chip once there is more than the thumbnail already shows. */
function MediaCount({ post, onOpen }: { post: ScheduledPost; onOpen: (urls: string[], index: number) => void }) {
  const t = useTranslations('posts.table')
  const count = post.content.mediaUrls?.length ?? 0
  if (count < 2) return null
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onOpen(post.content.mediaUrls!, 0)
      }}
      className="inline-flex items-center gap-1.5 px-1.5 py-[3px] bg-band rounded-[3px] hover:bg-flame-tint transition-colors"
      aria-label={t('mediaCount', { count })}
    >
      <Paperclip className="w-2.5 h-2.5 text-[#8C857D]" />
      <span className="font-mono text-[10px] font-semibold text-ink-muted tabular-nums">{count}</span>
    </button>
  )
}

/** Up to four platform marks, overlapped, then a count for the rest. */
function AccountStack({ rows }: { rows: PostRow[] }) {
  const shown = rows.slice(0, 4)
  const rest = rows.length - shown.length

  return (
    <span className="inline-flex items-center">
      {shown.map((row, i) => {
        const platform = row.platformAccounts[0]?.platform ?? row.post.platform ?? ''
        return (
          <PlatformAvatar
            key={row.post.id}
            platform={platform}
            title={row.platformAccounts[0]?.account?.accountName || getPlatformDisplayName(platform)}
            className={cn('ring-2 ring-white', i > 0 && '-ml-1.5')}
          />
        )
      })}
      {rest > 0 && (
        <span className="ml-1 font-mono text-[10px] text-ink-muted tabular-nums">+{rest}</span>
      )}
    </span>
  )
}

function When({
  post,
  group,
  now,
  onSchedule,
  className,
}: {
  post: ScheduledPost
  group: PostGroupKey
  now: Date
  /** Present when the viewer may schedule; turns "no date" into the control. */
  onSchedule?: (post: ScheduledPost) => void
  className?: string
}) {
  const t = useTranslations('posts.table')
  const tRel = useTranslations('posts.relative')
  // Not `undefined`: that resolves to the runtime's locale, which differs
  // between the server pass and the browser and throws a hydration mismatch.
  const locale = useLocale()

  if (!hasDate(post)) {
    const edited = post.updatedAt ?? post.createdAt
    return (
      <div className={cn(COL.when, 'flex flex-row sm:flex-col items-center sm:items-start gap-2 sm:gap-1', className)}>
        {onSchedule ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSchedule(post)
            }}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[4px] border border-dashed border-[#C9C2B7] font-sans text-[12px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
          >
            <CalendarPlus className="w-3 h-3" />
            {t('setDate')}
          </button>
        ) : (
          <span className="font-sans text-[13px] font-semibold text-ink-muted">{t('noDate')}</span>
        )}
        {edited && (
          <span className="font-mono text-[10px] text-ink-muted whitespace-nowrap">
            {t('edited', { when: relativeTime(edited, now, locale) })}
          </span>
        )}
      </div>
    )
  }

  const at = post.scheduledFor
  const sameYear = at.getFullYear() === now.getFullYear()
  const days = daysUntil(at, now)

  return (
    <div className={cn(COL.when, 'flex flex-row sm:flex-col items-baseline sm:items-start gap-2 sm:gap-[3px]', className)}>
      {/* "Thu, 29 Oct · 12:00" in mono. The month stays: the list spans
          months, and a bare "Thu 29" would not say which. */}
      <span className="font-mono text-[12px] text-ink whitespace-nowrap tabular-nums">
        {at.toLocaleDateString(locale, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          ...(sameYear ? {} : { year: 'numeric' }),
        })}
        <span className="text-ink-muted"> · </span>
        {at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
      </span>
      {showsRelativeTime(group) && (
        <span
          className={cn(
            'font-mono text-[10px] font-semibold whitespace-nowrap',
            days < 0 ? 'text-danger' : 'text-flame'
          )}
        >
          {days < 0
            ? tRel('overdue', { count: Math.abs(days) })
            : days === 0
              ? tRel('today')
              : days === 1
                ? tRel('tomorrow')
                : tRel('inDays', { count: days })}
        </span>
      )}
    </div>
  )
}

/** "2 hours ago", "yesterday", in the page's locale, from the page's clock. */
function relativeTime(date: Date, now: Date, locale: string): string {
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const minutes = Math.round((date.getTime() - now.getTime()) / 60_000)
  if (Math.abs(minutes) < 60) return rtf.format(Math.min(minutes, 0), 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  const days = daysUntil(date, now)
  if (Math.abs(days) < 30) return rtf.format(days, 'day')
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}

function AccountMark({
  platform,
  account,
}: {
  platform: string
  account: SocialAccount | null
}) {
  const name = getPlatformDisplayName(platform)
  const raw = account?.accountHandle || account?.accountName || name
  // A Business Profile location has no handle: its name, never "@" anything.
  const handle =
    account?.platform === 'google_business' ? account.accountName || name : raw.startsWith('@') ? raw : `@${raw}`

  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <PlatformAvatar platform={platform} size={20} />
      <span className="font-sans text-[13px] text-ink truncate max-w-[220px]">
        {handle}
      </span>
    </span>
  )
}

/** Only rendered once there is somewhere to link: the post, or a TikTok profile. */
function PublishedLink({
  post,
  first,
}: {
  post: ScheduledPost
  first: { platform: string; account: SocialAccount | null } | null
}) {
  const t = useTranslations('posts.table')
  if (post.status !== 'published' || !first) return null
  const link = getPublishedLink(post, first.platform, first.account)
  if (!link) return null
  const name = getPlatformDisplayName(first.platform)

  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1.5 font-mono text-[10px] text-ink-muted hover:text-flame transition-colors"
    >
      <ExternalLink className="w-2.5 h-2.5" />
      {t(link.kind === 'profile' ? 'viewProfileOn' : 'viewOn', { platform: name })}
    </a>
  )
}

/* -------------------------------------------------------------------------- */

/**
 * Views, likes, comments, for posts that went out.
 *
 * Read from the metrics already on the post (refreshed by the 6h cron), so it
 * costs no fetch. Shares are left out: three numbers fit the column, and
 * reach plus reactions is what says whether a post landed.
 */
function Performance({ post }: { post: ScheduledPost }) {
  const metrics = getPostOverallStatus(post) === 'success' ? getAggregatedMetrics(post) : null
  return <Metrics metrics={metrics} />
}

function CampaignPerformance({ rows }: { rows: PostRow[] }) {
  const all = rows
    .filter((r) => getPostOverallStatus(r.post) === 'success')
    .map((r) => getAggregatedMetrics(r.post))
    .filter((m): m is NonNullable<typeof m> => !!m)
  const metrics = all.length
    ? all.reduce((a, b) => ({
        likes: a.likes + b.likes,
        comments: a.comments + b.comments,
        shares: a.shares + b.shares,
        impressions: a.impressions + b.impressions,
      }))
    : null
  return <Metrics metrics={metrics} />
}

function Metrics({ metrics }: { metrics: ReturnType<typeof getAggregatedMetrics> }) {
  const t = useTranslations('posts.table')
  if (!metrics) {
    return (
      <div className={cn(COL.perf, 'sm:order-6')}>
        <span className="font-mono text-[11px] text-[#C9C2B7]" aria-hidden>—</span>
      </div>
    )
  }
  const items = [
    { icon: Eye, value: metrics.impressions, label: t('metricViews') },
    { icon: Heart, value: metrics.likes, label: t('metricLikes') },
    { icon: MessageCircle, value: metrics.comments, label: t('metricComments') },
  ]
  return (
    <div className={cn(COL.perf, 'sm:order-6 items-center gap-3.5')}>
      {items.map(({ icon: Icon, value, label }) => (
        <span key={label} className="inline-flex items-center gap-1" title={label}>
          <Icon className="w-3 h-3 text-[#8C857D]" aria-hidden />
          <span className="font-mono text-[11px] font-semibold text-ink tabular-nums">
            {formatMetricNumber(value)}
          </span>
          <span className="sr-only">{label}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * Edit and Clone, one click away on wide screens.
 *
 * Shortcuts, not a replacement: both are also in the kebab, which stays
 * visible on every row. The old hover-only controls were removed because they
 * were the only way in and touch could not reach them; these are a second way
 * in, so that concern does not apply.
 */
function QuickActions({
  post,
  onEditPost,
  onReusePost,
  label,
}: {
  post: ScheduledPost
  onEditPost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  label: (key: 'editPost' | 'reusePost') => string
}) {
  const canEdit = !!onEditPost && post.status !== 'published'
  const items = [
    canEdit && { key: 'editPost' as const, icon: Pencil, run: () => onEditPost!(post) },
    !canEdit && onReusePost && { key: 'reusePost' as const, icon: Copy, run: () => onReusePost(post) },
  ].filter(Boolean) as Array<{ key: 'editPost' | 'reusePost'; icon: typeof Pencil; run: () => void }>

  return (
    <>
      {items.map(({ key, icon: Icon, run }) => (
        <button
          key={key}
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            run()
          }}
          aria-label={label(key)}
          title={label(key)}
          className="hidden lg:inline-flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 items-center justify-center w-[26px] h-[26px] rounded-[4px] border border-[#D8D3C9] bg-white text-ink hover:border-ink transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
        >
          <Icon className="w-3.5 h-3.5" />
        </button>
      ))}
    </>
  )
}

/* -------------------------------------------------------------------------- */

/**
 * Every action lives in the kebab.
 *
 * The old row carried up to six icon buttons that appeared on hover, which
 * meant the row's controls were invisible until you were already pointing at
 * them and unreachable entirely by touch. `QuickActions` repeats two of these
 * on hover, as shortcuts only; this menu stays the complete set.
 */
function RowActions({
  row,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  onSchedule,
  review,
}: {
  row: PostRow
  /** Approve and Request changes, on a held post the viewer may decide on. */
  review?: { approve: () => void; requestChanges: () => void; approving: boolean }
  onPreviewClick?: (row: PostRow, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  onSchedule: (post: ScheduledPost) => void
}) {
  const t = useTranslations('posts.table')
  const tToasts = useTranslations('toasts.common')
  const tApproval = useTranslations('posts.approval')
  const { user } = useAuth()
  const { post, platformAccounts } = row
  const [busy, setBusy] = React.useState<'postNow' | 'unschedule' | null>(null)

  const overall = getPostOverallStatus(post)
  const canSchedule = (post.status === 'draft' || post.status === 'scheduled') && overall !== 'failed'
  const canPreview = platformAccounts.length > 0 && !!onPreviewClick
  const canPostNow = post.status === 'scheduled' || post.status === 'draft'
  const canMoveToDraft = post.status === 'scheduled'
  const canRetry = post.status === 'failed' && !!onEditPost
  const canEdit = !!onEditPost && post.status !== 'published'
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
      // A minute out rather than now: the publish path is a Cloud Task, and a
      // time already in the past races the scheduler that is meant to pick it up.
      const at = new Date()
      at.setMinutes(at.getMinutes() + 1)

      const token = await user.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          postId: post.id,
          scheduledFor: at.toISOString(),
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
          toast.success(tToasts('postScheduledForNow'))
        }
        onRefresh?.()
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
          className="inline-flex items-center justify-center w-[26px] h-[26px] rounded-[3px] text-[#8C857D] hover:text-ink hover:bg-band transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
          aria-label={t('actions')}
        >
          <MoreVertical className="w-4 h-4" />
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
            <DropdownMenuItem onClick={(e) => onPreviewClick!(row, e as unknown as React.MouseEvent)}>
              <Eye />
              {t('previewPost')}
            </DropdownMenuItem>
          )}
          {canSchedule && (
            <DropdownMenuItem onClick={() => onSchedule(post)}>
              <Clock />
              {t('schedulePost')}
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
