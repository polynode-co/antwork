'use client'

import * as React from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'
import type { PerformanceRow } from '@/lib/metrics/performance'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { formatRate } from '@/lib/metrics/analytics-summary'

const TOP_N = 5

function measured(cell: PerformanceRow['metrics'][keyof PerformanceRow['metrics']] | undefined) {
  return cell?.state === 'measured' && typeof cell.value === 'number' ? cell.value : null
}

/**
 * The best posts in the window, by engagement rate.
 *
 * Rate rather than raw engagement: a post that reached ten thousand people and
 * got eighty replies is not the lesson a post that reached two hundred and got
 * forty is. Posts whose rate could not be computed are excluded rather than
 * ranked last — an unmeasurable post has no position in an ordering by
 * measurement.
 */
export function TopPostsPanel({
  rows,
  workspaceId,
  filterLabel,
  onClearFilter,
}: {
  rows: PerformanceRow[]
  workspaceId: string
  /** Set when the list is narrowed to a heatmap slot. */
  filterLabel?: string
  onClearFilter?: () => void
}) {
  const t = useTranslations('analytics.topPosts')
  const { user } = useAuth()
  // Every row here is a PUBLISHED post, and compose refuses to open one
  // ("only draft and scheduled posts can be edited"). The details modal is
  // what a reader wants from an analytics row anyway: metrics, timeline, the
  // link out to the platform.
  const [selected, setSelected] = React.useState<{
    post: ScheduledPost
    socialAccounts: SocialAccount[]
    /** The row's platform, which is not always the post's bound one. */
    platform: string
  } | null>(null)
  const [pendingId, setPendingId] = React.useState<string | null>(null)

  const openPost = React.useCallback(
    async (postId: string, platform: string) => {
      if (!user || !workspaceId) return
      setPendingId(postId)
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/posts/${postId}?workspaceId=${encodeURIComponent(workspaceId)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok) throw new Error(`post ${res.status}`)
        const json = (await res.json()) as {
          post: ScheduledPost
          socialAccounts?: SocialAccount[]
        }
        setSelected({ post: json.post, socialAccounts: json.socialAccounts ?? [], platform })
      } catch {
        // error-reporting: log-only — the route reports its own failures with
        // frames, and a 404 here just means the post was deleted since the
        // window was fetched.
        toast.error(t('loadFailed'))
      } finally {
        setPendingId(null)
      }
    },
    [user, workspaceId, t],
  )

  const top = React.useMemo(
    () =>
      rows
        .filter((row) => row.rate !== null)
        .sort((a, b) => (b.rate as number) - (a.rate as number))
        .slice(0, TOP_N),
    [rows]
  )

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-[4px] border-[1.5px] border-ink bg-paper shadow-[0_3px_0_0_theme(colors.lift)]">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3.5 border-b-[1.5px] border-ink bg-band px-5 py-[15px]">
        <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
        {filterLabel ? (
          /* Says what the list is showing AND how to leave. A narrowed panel
             with no way back is how a reader ends up believing they have four
             posts. */
          <button
            type="button"
            onClick={onClearFilter}
            className="flex items-center gap-1.5 rounded-[3px] bg-flame-tint px-2 py-1 font-sans text-[11px] font-semibold text-ink hover:bg-flame/20 transition-colors"
          >
            {filterLabel}
            <X className="h-3 w-3" />
          </button>
        ) : (
          <span className="font-mono text-[9px] font-semibold tracking-[0.122em] text-[#8C857D]">
            {t('subtitle')}
          </span>
        )}
      </div>

      {top.length === 0 ? (
        <p className="px-5 py-10 text-center font-sans text-[13px] text-ink-muted">
          {filterLabel ? t('emptyInSlot') : t('empty')}
        </p>
      ) : (
        <ul className="flex flex-col overflow-auto">
          {top.map((row, i) => {
            const impressions = measured(row.metrics.impressions) ?? measured(row.metrics.reach)
            return (
              <li key={row.postId} className={i < top.length - 1 ? 'border-b border-rule' : undefined}>
                <button
                  type="button"
                  onClick={() => openPost(row.postId, row.platform)}
                  disabled={pendingId !== null}
                  title={t('openPost')}
                  className={`flex w-full items-center gap-4 px-5 py-[13px] text-left transition-colors hover:bg-band focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40 disabled:cursor-wait${
                    pendingId === row.postId ? ' opacity-60' : ''
                  }`}
                >
                <span className="shrink-0 font-mono text-[11px] font-semibold text-flame tabular-nums">
                  {String(i + 1).padStart(2, '0')}
                </span>

                <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
                  <p className="line-clamp-2 font-sans text-[13px] leading-[19px] text-ink">
                    {row.text || t('untitled')}
                  </p>
                  <span className="font-mono text-[10px] text-ink-muted">
                    {row.platform === UNATTRIBUTED
                      ? t('unattributed')
                      : getPlatformDisplayName(row.platform)}
                  </span>
                </div>

                <div className="hidden w-[74px] shrink-0 flex-col items-end gap-[2px] sm:flex">
                  <span className="font-mono text-[13px] font-semibold text-ink tabular-nums">
                    {impressions === null ? '—' : impressions.toLocaleString()}
                  </span>
                  <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                    {t('impr')}
                  </span>
                </div>

                <div className="hidden w-[74px] shrink-0 flex-col items-end gap-[2px] sm:flex">
                  <span className="font-mono text-[13px] font-semibold text-ink tabular-nums">
                    {row.engagement === null ? '—' : row.engagement.toLocaleString()}
                  </span>
                  <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                    {t('eng')}
                  </span>
                </div>

                <span className="shrink-0 rounded-[3px] bg-flame-tint px-[9px] py-[5px] font-mono text-[12px] font-semibold text-ink tabular-nums">
                  {formatRate(row.rate)}
                </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {selected && (
        <PostPreviewModal
          post={selected.post}
          socialAccounts={selected.socialAccounts}
          // The row's platform, not the post's binding — see the modal prop.
          platform={selected.platform}
          open
          onOpenChange={(open) => !open && setSelected(null)}
        />
      )}
    </div>
  )
}
