'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { CircleX, Link2, RotateCw, Trash2, TriangleAlert } from 'lucide-react'
import type { PlatformError, ScheduledPost } from '@/types/database'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { useAuth } from '@/components/auth/auth-context'
import { reportHandledError } from '@/lib/error-reporting'
import { offerUploadLimitSchedule, uploadLimitEarliest } from '../shared/upload-limit-offer'
import { isPostLimitRefusal, offerPostLimitUpgrade } from '../shared/post-limit-offer'
import { offerTikTokAudience, tiktokAudienceRefusal } from '../shared/tiktok-audience-offer'
import { accountLabel, displayHandle } from '@/lib/platforms/display-handle'
import { getPlatformDisplayName } from '../shared/table-utils'
import { PlatformAvatar } from './platform-avatar'
import type { PostRow } from './posts-table'

/** Collapsed past this many, so a bad week cannot push the list off screen. */
const COLLAPSED_LIMIT = 4

/**
 * Failed posts, pulled out of the list into one place that says why.
 *
 * As a group heading these read as rows with "52 days late" beside them, which
 * is true and useless: the date is not the problem. What a failed post needs is
 * the reason and the fix, and an account whose token died fails every post
 * behind it. So the panel names the
 * disconnected accounts once, offers the reconnect, and keeps Retry for the
 * posts whose account can actually take a retry. Retrying into a dead token
 * fails identically and only adds another error.
 */
export function AttentionPanel({
  rows,
  onEditPost,
  onDeletePost,
  onRowClick,
  onReconnect,
  onRefresh,
}: {
  rows: PostRow[]
  onEditPost: (post: ScheduledPost) => void
  /** Opens the page's delete confirmation. A failed post lives only here, so this is its one delete. */
  onDeletePost: (post: ScheduledPost) => void
  onRowClick?: (post: ScheduledPost) => void
  onReconnect: () => void
  onRefresh: () => void | Promise<void>
}) {
  const t = useTranslations('posts.attention')
  const tToasts = useTranslations('toasts.common')
  const tDetails = useTranslations('posts.details')
  const locale = useLocale()
  const { user } = useAuth()
  const [expanded, setExpanded] = React.useState(false)
  const [busy, setBusy] = React.useState<Set<string>>(new Set())

  const disconnected = React.useMemo(() => {
    // `useSocialAccounts` only returns active accounts, so a post whose token
    // died arrives with no account at all. Name it by platform then.
    const names = new Set<string>()
    for (const row of rows) {
      if (isRetryable(row)) continue
      const account = row.platformAccounts[0]?.account
      names.add((account && (displayHandle(account) || account.accountName)) || getPlatformDisplayName(row.platform))
    }
    return [...names]
  }, [rows])

  const retryable = rows.filter((r) => isRetryable(r))
  const shown = expanded ? rows : rows.slice(0, COLLAPSED_LIMIT)

  const retry = async (targets: PostRow[]) => {
    if (!user?.uid) return toast.error(tToasts('mustBeLoggedIn'))
    const ids = targets.map((r) => r.post.id)
    setBusy((b) => new Set([...b, ...ids]))
    let ok = 0
    let quota = false
    // Posts the YouTube channel's daily upload limit held back, with when it passes.
    const limited: Array<{ id: string; at: Date }> = []
    // The first post refused for having no TikTok audience, opened where it is chosen.
    let audience: string | null = null
    try {
      const token = await user.getIdToken()
      // One at a time: each retry commits a plan slot, and parallel commits
      // would race the quota check they each run.
      for (const id of ids) {
        const res = await fetch('/api/posts/retry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ postId: id }),
        })
        if (res.ok) {
          ok++
          continue
        }
        // error-reporting: log-only — a body that will not parse is counted as a failed retry.
        const data = await res.json().catch(() => null)
        // The plan's monthly limit stops the rest too; an account's daily cap
        // (also a 429) stops only that post.
        if (isPostLimitRefusal(data)) {
          quota = true
          break
        }
        const at = uploadLimitEarliest(data)
        if (at) limited.push({ id, at })
        audience ??= tiktokAudienceRefusal(data, id)
      }
    } catch (error) {
      reportHandledError(error, 'posts_attention.retry')
    } finally {
      setBusy((b) => {
        const next = new Set(b)
        ids.forEach((id) => next.delete(id))
        return next
      })
    }
    if (ok > 0) toast.success(t('retried', { count: ok }))
    if (limited.length > 0) {
      offerUploadLimitSchedule({
        postIds: limited.map((l) => l.id),
        earliest: new Date(Math.max(...limited.map((l) => l.at.getTime()))),
        locale,
        t: tDetails,
        getToken: () => user!.getIdToken(),
        userId: user!.uid,
        onScheduled: onRefresh,
      })
    }
    if (quota) offerPostLimitUpgrade({ message: t('quota'), workspaceId: targets[0]?.post.workspaceId, label: tDetails('postLimitUpgrade') })
    else if (audience) {
      offerTikTokAudience({
        message: tDetails('tiktokAudience'),
        workspaceId: targets[0]?.post.workspaceId,
        postId: audience,
        label: tDetails('tiktokAudienceAction'),
      })
    } else if (ok + limited.length < ids.length) toast.error(t('retryFailed', { count: ids.length - ok - limited.length }))
    await onRefresh()
  }

  if (rows.length === 0) return null

  return (
    <section
      aria-labelledby="attention-title"
      className="mt-5 mb-1 rounded-[8px] border border-rule bg-white overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 min-h-[44px] bg-[#FFF8F6] border-b border-rule">
        <div className="flex items-center gap-2.5 min-w-0">
          <TriangleAlert className="w-3.5 h-3.5 shrink-0 text-danger" aria-hidden />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
            <h2 id="attention-title" className="font-sans text-[13.5px] font-semibold text-ink">
              {t('title', { count: rows.length })}
            </h2>
            <p className="font-sans text-[12.5px] text-ink-soft">
              {disconnected.length > 0
                ? t('disconnected', { accounts: disconnected.join(', '), count: disconnected.length })
                : t('subtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {retryable.length > 1 && (
            <PanelButton onClick={() => retry(retryable)} disabled={retryable.some((r) => busy.has(r.post.id))}>
              <RotateCw className="w-3.5 h-3.5" />
              {t('retryAll', { count: retryable.length })}
            </PanelButton>
          )}
          {disconnected.length > 0 && (
            <PanelButton primary onClick={onReconnect}>
              <Link2 className="w-3.5 h-3.5" />
              {t('reconnect', { count: disconnected.length })}
            </PanelButton>
          )}
        </div>
      </div>

      <ul>
        {shown.map((row) => (
          <FailedRow
            key={row.post.id}
            row={row}
            busy={busy.has(row.post.id)}
            onOpen={onRowClick}
            onEdit={onEditPost}
            onDelete={onDeletePost}
            onRetry={() => retry([row])}
          />
        ))}
      </ul>

      {rows.length > COLLAPSED_LIMIT && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="w-full px-4 h-9 border-t border-rule bg-white font-sans text-[12.5px] font-medium text-ink-soft hover:text-ink transition-colors"
        >
          {expanded ? t('showFewer') : t('showAll', { count: rows.length })}
        </button>
      )}
    </section>
  )
}

function FailedRow({
  row,
  busy,
  onOpen,
  onEdit,
  onDelete,
  onRetry,
}: {
  row: PostRow
  busy: boolean
  onOpen?: (post: ScheduledPost) => void
  onEdit: (post: ScheduledPost) => void
  onDelete: (post: ScheduledPost) => void
  onRetry: () => void
}) {
  const t = useTranslations('posts.attention')
  const tTable = useTranslations('posts.table')
  const locale = useLocale()
  const { post, platformAccounts } = row
  const first = platformAccounts[0] ?? null
  // "@handle", or the name for an account without one (a Business Profile location).
  const label = first?.account ? accountLabel(first.account) : null
  const reason = failureReason(row)
  const canRetry = isRetryable(row)

  return (
    <li
      className={cn(
        'flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 px-4 py-2 sm:py-0 sm:min-h-[44px] bg-white border-t border-rule first:border-t-0',
        onOpen && 'cursor-pointer hover:bg-band/60'
      )}
      onClick={onOpen ? () => onOpen(post) : undefined}
    >
      <div className="flex items-center gap-3 flex-1 min-w-0">
        {first && <PlatformAvatar platform={first.platform} size={20} />}
        <div className="min-w-0">
          <p className="font-sans text-[13px] font-medium text-ink truncate">
            {post.content.text || <span className="italic text-ink-muted">{tTable('noContent')}</span>}
          </p>
          <p className="font-mono text-[11px] text-ink-muted truncate">
            {[
              label,
              t('wasDue', {
                date: post.scheduledFor.toLocaleDateString(locale, { day: 'numeric', month: 'short' }),
              }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>

      <p
        className="sm:w-[280px] shrink-0 flex items-center gap-1.5 font-sans text-[12.5px] text-danger min-w-0"
        title={reason.detail}
      >
        <CircleX className="w-3 h-3 shrink-0" aria-hidden />
        <span className="truncate">{reason.label ?? t(reason.key!, { platform: getPlatformDisplayName(row.platform) })}</span>
      </p>

      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
        <PanelButton small onClick={() => onEdit(post)}>
          {t('edit')}
        </PanelButton>
        <PanelButton
          small
          onClick={onRetry}
          disabled={!canRetry || busy}
          title={canRetry ? undefined : t('reconnectFirst')}
        >
          <RotateCw className={cn('w-3 h-3', busy && 'animate-spin')} />
          {t('retry')}
        </PanelButton>
        <PanelButton small onClick={() => onDelete(post)} aria-label={t('delete')} title={t('delete')}>
          <Trash2 className="w-3 h-3" aria-hidden />
        </PanelButton>
      </div>
    </li>
  )
}

function PanelButton({
  children,
  primary,
  small,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean; small?: boolean }) {
  return (
    <button type="button" {...props} className={flatButtonClass(primary ? 'primary' : 'neutral', small ? 'xs' : 'sm')}>
      {children}
    </button>
  )
}

/**
 * A dead token fails every retry the same way, so it is not offered. An
 * account missing from the list is one that is inactive or gone.
 */
function isRetryable(row: PostRow): boolean {
  const account = row.platformAccounts[0]?.account
  return !!account && account.isActive !== false
}

/**
 * The one line that says why. A disconnected account outranks whatever error
 * the platform returned, because it is both the likelier cause and the only
 * one with a fix here.
 */
function failureReason(row: PostRow): { label?: string; key?: string; detail?: string } {
  if (!isRetryable(row)) return { key: 'reasonDisconnected' }

  const status = row.post.platformStatus?.[row.platform as keyof NonNullable<ScheduledPost['platformStatus']>]
  if (status && typeof status === 'object' && status.status === 'failed') {
    const error = status as PlatformError
    if (error.errorMessage) {
      return { label: error.errorMessage, detail: [error.errorMessage, error.actionableAdvice].filter(Boolean).join('\n') }
    }
  }
  if (row.post.errorMessage) return { label: row.post.errorMessage, detail: row.post.errorMessage }
  return { key: 'reasonUnknown' }
}
