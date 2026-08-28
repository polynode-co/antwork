'use client'

import React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  MoreVertical,
  Paperclip,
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
import {
  getPlatformDisplayName,
  getPlatformLogo,
  getPostOverallStatus,
  getPublishedUrl,
  type PostPlatformRow,
} from '../shared/table-utils'
import {
  daysUntil,
  groupKeyFor,
  hasDate,
  showsRelativeTime,
  type PostGroupKey,
} from '../shared/post-groups'

export type PostRow = PostPlatformRow & {
  platformAccounts: Array<{ platform: string; account: SocialAccount | null }>
}

/**
 * Four columns: when, what, what state, what you can do about it.
 *
 * The table it replaces had eight — status, account, created, scheduled,
 * content, media, engagement, actions — of which created and scheduled were
 * the same fact twice, media was three small thumbnails, and
 * engagement duplicated the analytics page against a different clock. Content
 * is the column people scan; it now has the width to be scanned.
 */
export function PostsTable({
  rows,
  now,
  loading,
  hideActions,
  onRowClick,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  empty,
}: {
  /** Already filtered, ordered by `orderRows`, and sliced to the page. */
  rows: PostRow[]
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
  /** Rendered in place of the rows when there are none and nothing is loading. */
  empty?: React.ReactNode
}) {
  const t = useTranslations('posts.table')
  const [previewMedia, setPreviewMedia] = React.useState<{ urls: string[]; index: number } | null>(null)
  const [postToSchedule, setPostToSchedule] = React.useState<ScheduledPost | null>(null)

  // Group boundaries are derived from the page's own rows, so the count beside
  // a heading is the number of rows under it — countable by the reader, unlike
  // a whole-collection total sitting above a partial page.
  const sections = React.useMemo(() => {
    const out: Array<{ key: PostGroupKey; rows: PostRow[] }> = []
    for (const row of rows) {
      const key = groupKeyFor(row.post, now)
      const last = out[out.length - 1]
      if (last && last.key === key) last.rows.push(row)
      else out.push({ key, rows: [row] })
    }
    return out
  }, [rows, now])

  return (
    <>
      <ColumnHead />

      {loading ? (
        <RowSkeletons />
      ) : rows.length === 0 ? (
        empty ?? null
      ) : (
        sections.map((section) => (
          <React.Fragment key={section.key}>
            <GroupHeading group={section.key} count={section.rows.length} />
            {section.rows.map((row) => (
              <Row
                key={row.post.id}
                row={row}
                group={section.key}
                now={now}
                hideActions={hideActions}
                onRowClick={onRowClick}
                onPreviewClick={onPreviewClick}
                onEditPost={onEditPost}
                onDeletePost={onDeletePost}
                onReusePost={onReusePost}
                onRefresh={onRefresh}
                onSchedule={setPostToSchedule}
                onOpenMedia={(urls, index) => setPreviewMedia({ urls, index })}
              />
            ))}
          </React.Fragment>
        ))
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

const HEAD_LABEL = 'font-mono text-[9px] font-semibold tracking-[0.14em] text-[#8C857D]'

function ColumnHead() {
  const t = useTranslations('posts.table')
  return (
    <div className="hidden sm:flex items-center gap-5 px-1 py-3.5 border-b border-[#D8D3C9] sticky top-0 z-10 bg-paper">
      <span className={cn(HEAD_LABEL, 'w-[150px] shrink-0')}>{t('when')}</span>
      <span className={cn(HEAD_LABEL, 'flex-1')}>{t('post')}</span>
      <span className={cn(HEAD_LABEL, 'w-[118px] shrink-0')}>{t('state')}</span>
      <span className="w-[30px] shrink-0" aria-hidden />
    </div>
  )
}

function GroupHeading({ group, count }: { group: PostGroupKey; count: number }) {
  const t = useTranslations('posts.groups')
  return (
    <div className="flex items-center justify-between gap-3 px-1 pt-4 pb-2.5">
      <h2 className="font-mono text-[9px] font-semibold tracking-[0.16em] text-ink">
        {t(group)}
      </h2>
      <span className="font-mono text-[9px] tracking-[0.09em] text-[#8C857D]">
        {t('count', { count })}
        {group === 'drafts' && ` · ${t('noDateSet')}`}
      </span>
    </div>
  )
}

function RowSkeletons() {
  return (
    <div aria-busy="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-start gap-5 px-1 py-4 border-b border-rule">
          <div className="w-[150px] shrink-0 flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-16" />
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="flex-1 flex flex-col gap-2">
            <Skeleton className="h-4 w-full max-w-[520px]" />
            <Skeleton className="h-3 w-40" />
          </div>
          <Skeleton className="h-6 w-[92px] shrink-0" />
          <span className="w-[30px] shrink-0" />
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
}

function Row({
  row,
  group,
  now,
  hideActions,
  onRowClick,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  onSchedule,
  onOpenMedia,
}: {
  row: PostRow
  group: PostGroupKey
  now: Date
  hideActions?: boolean
  onRowClick?: (post: ScheduledPost) => void
  onPreviewClick?: (row: PostRow, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  onSchedule: (post: ScheduledPost) => void
  onOpenMedia: (urls: string[], index: number) => void
}) {
  const t = useTranslations('posts.table')
  const tStatus = useTranslations('posts.status')
  const { post, platformAccounts } = row
  const status = getPostOverallStatus(post)
  const first = platformAccounts[0] ?? null
  const mediaCount = post.content.mediaUrls?.length ?? 0

  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-5 px-1 py-[15px]',
        'border-b border-rule transition-colors',
        onRowClick && 'cursor-pointer hover:bg-band'
      )}
      onClick={onRowClick ? () => onRowClick(post) : undefined}
    >
      <When post={post} group={group} now={now} />

      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <p className="font-sans text-[14px] leading-[21px] text-ink line-clamp-2 break-words">
          {post.content.text || <span className="italic text-ink-muted">{t('noContent')}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          {first && <AccountMark platform={first.platform} account={first.account} />}
          {mediaCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenMedia(post.content.mediaUrls!, 0)
              }}
              className="inline-flex items-center gap-1.5 px-1.5 py-[3px] bg-band rounded-[3px] hover:bg-flame-tint transition-colors"
              aria-label={t('mediaCount', { count: mediaCount })}
            >
              <Paperclip className="w-2.5 h-2.5 text-[#8C857D]" />
              <span className="font-mono text-[10px] font-semibold text-ink-muted tabular-nums">
                {mediaCount}
              </span>
            </button>
          )}
          <PublishedLink post={post} first={first} />
        </div>
      </div>

      {/* `sm:contents` dissolves this wrapper at the breakpoint, so state and
          actions become their own columns on wide screens and share one line
          under the content on narrow ones. */}
      <div className="flex items-center justify-between gap-3 sm:contents">
        <div className="sm:w-[118px] shrink-0">
          <StatusChip status={CHIP_STATUS[status] ?? 'draft'} label={tStatus(status)} />
        </div>

        <div className="w-[30px] shrink-0 flex justify-end">
          {!hideActions && (
            <RowActions
              row={row}
              onPreviewClick={onPreviewClick}
              onEditPost={onEditPost}
              onDeletePost={onDeletePost}
              onReusePost={onReusePost}
              onRefresh={onRefresh}
              onSchedule={onSchedule}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function When({ post, group, now }: { post: ScheduledPost; group: PostGroupKey; now: Date }) {
  const t = useTranslations('posts.table')
  const tRel = useTranslations('posts.relative')
  // Not `undefined`: that resolves to the runtime's locale, which differs
  // between the server pass and the browser and throws a hydration mismatch.
  const locale = useLocale()

  if (!hasDate(post)) {
    return (
      <div className="sm:w-[150px] shrink-0">
        <span className="font-sans text-[13px] font-semibold text-ink-muted">{t('noDate')}</span>
      </div>
    )
  }

  const at = post.scheduledFor
  const sameYear = at.getFullYear() === now.getFullYear()
  const days = daysUntil(at, now)

  return (
    <div className="sm:w-[150px] shrink-0 flex flex-row sm:flex-col items-baseline sm:items-start gap-2 sm:gap-[3px]">
      <span className="font-sans text-[13px] font-semibold text-ink whitespace-nowrap">
        {at.toLocaleDateString(locale, {
          day: 'numeric',
          month: 'short',
          ...(sameYear ? {} : { year: 'numeric' }),
        })}
      </span>
      <span className="font-mono text-[11px] text-ink-muted whitespace-nowrap">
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

function AccountMark({
  platform,
  account,
}: {
  platform: string
  account: SocialAccount | null
}) {
  const logo = getPlatformLogo(platform)
  const name = getPlatformDisplayName(platform)
  const handle = account?.accountHandle || account?.accountName || name

  return (
    <span className="inline-flex items-center gap-2 min-w-0">
      <span className="w-[19px] h-[19px] shrink-0 flex items-center justify-center bg-band border border-[#D8D3C9] rounded-[3px] overflow-hidden">
        {logo ? (
          <Image src={logo} alt={name} width={11} height={11} className="object-contain" />
        ) : (
          <span className="font-mono text-[8px] text-ink-muted">{name.slice(0, 1)}</span>
        )}
      </span>
      <span className="font-mono text-[11px] text-ink-muted truncate max-w-[220px]">
        {handle.startsWith('@') ? handle : `@${handle}`}
      </span>
    </span>
  )
}

/** Only rendered once the platform actually handed back a URL. */
function PublishedLink({
  post,
  first,
}: {
  post: ScheduledPost
  first: { platform: string; account: SocialAccount | null } | null
}) {
  const t = useTranslations('posts.table')
  if (post.status !== 'published' || !first) return null
  const url = getPublishedUrl(post, first.platform, first.account)
  if (!url) return null
  const name = getPlatformDisplayName(first.platform)

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1.5 font-mono text-[10px] text-ink-muted hover:text-flame transition-colors"
    >
      <ExternalLink className="w-2.5 h-2.5" />
      {t('viewOn', { platform: name })}
    </a>
  )
}

/* -------------------------------------------------------------------------- */

/**
 * Every action lives in the kebab.
 *
 * The old row carried up to six icon buttons that appeared on hover, which
 * meant the row's controls were invisible until you were already pointing at
 * them and unreachable entirely by touch.
 */
function RowActions({
  row,
  onPreviewClick,
  onEditPost,
  onDeletePost,
  onReusePost,
  onRefresh,
  onSchedule,
}: {
  row: PostRow
  onPreviewClick?: (row: PostRow, e: React.MouseEvent) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  onReusePost?: (post: ScheduledPost) => void
  onRefresh?: () => void
  onSchedule: (post: ScheduledPost) => void
}) {
  const t = useTranslations('posts.table')
  const tToasts = useTranslations('toasts.common')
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
    !canSchedule && !canPreview && !canPostNow && !canMoveToDraft &&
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
        toast.success(tToasts('postScheduledForNow'))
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
        <DropdownMenuContent align="end" className="w-52">
          {canEdit && (
            <DropdownMenuItem onClick={() => onEditPost!(post)}>
              <FileText className="w-4 h-4 mr-2" />
              {t('editPost')}
            </DropdownMenuItem>
          )}
          {canPreview && (
            <DropdownMenuItem onClick={(e) => onPreviewClick!(row, e as unknown as React.MouseEvent)}>
              <Eye className="w-4 h-4 mr-2" />
              {t('previewPost')}
            </DropdownMenuItem>
          )}
          {canSchedule && (
            <DropdownMenuItem onClick={() => onSchedule(post)}>
              <Clock className="w-4 h-4 mr-2" />
              {t('schedulePost')}
            </DropdownMenuItem>
          )}
          {canPostNow && (
            <DropdownMenuItem onClick={handlePostNow} disabled={busy === 'postNow'}>
              <Send className="w-4 h-4 mr-2" />
              {busy === 'postNow' ? t('postingNow') : t('postNow')}
            </DropdownMenuItem>
          )}
          {canMoveToDraft && (
            <DropdownMenuItem onClick={handleUnschedule} disabled={busy === 'unschedule'}>
              <FileText className="w-4 h-4 mr-2" />
              {busy === 'unschedule' ? t('movingToDraft') : t('moveToDraft')}
            </DropdownMenuItem>
          )}
          {canRetry && (
            <DropdownMenuItem onClick={() => onEditPost!(post)}>
              <RotateCw className="w-4 h-4 mr-2" />
              {t('retryEditPost')}
            </DropdownMenuItem>
          )}
          {canReuse && (
            <DropdownMenuItem onClick={() => onReusePost!(post)}>
              <Copy className="w-4 h-4 mr-2" />
              {t('reusePost')}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem onClick={() => onDeletePost!(post)} className="text-danger focus:text-danger">
              <Trash2 className="w-4 h-4 mr-2" />
              {t('deletePost')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
