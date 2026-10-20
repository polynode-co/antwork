'use client'

import * as React from 'react'
import Image from 'next/image'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { PanelHeader, panelClass } from '@/components/ui/app-surface'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { formatRate } from '@/lib/metrics/analytics-summary'

const TOP_N = 5

function measured(cell: PerformanceRow['metrics'][keyof PerformanceRow['metrics']] | undefined) {
  return cell?.state === 'measured' && typeof cell.value === 'number' ? cell.value : null
}

/** A measured number, or a dash for anything else (unsupported, unread, withheld). */
function formatCell(cell: PerformanceRow['metrics'][keyof PerformanceRow['metrics']] | undefined): string {
  const value = measured(cell)
  return value === null ? '—' : value.toLocaleString()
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
  accounts = [],
  filterLabel,
  onClearFilter,
}: {
  rows: PerformanceRow[]
  workspaceId: string
  /** Names the account a row was posted from, when the row carries one. */
  accounts?: PerformanceAccount[]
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

  // Bars are scaled to the best rate in the list, so the leader fills its
  // track and the rest read as fractions of it.
  const peakRate = top.length ? (top[0].rate as number) : 0
  const accountFor = (id?: string) => (id ? accounts.find((a) => a.id === id) : undefined)

  return (
    <div className={panelClass('flex min-w-0 flex-col overflow-hidden')}>
      <PanelHeader look="landing"
        title={t('title')}
        actions={
          filterLabel ? (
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
            <span className="font-mono text-[10px] lowercase tracking-[0.04em] text-[#8C857D]">
              {t('subtitle')}
            </span>
          )
        }
      />

      {top.length === 0 ? (
        <p className="px-5 py-10 text-center font-sans text-[13px] text-ink-muted">
          {filterLabel ? t('emptyInSlot') : t('empty')}
        </p>
      ) : (
        <ul className="flex flex-col">
          {top.map((row, i) => {
            const impressions = measured(row.metrics.impressions) ?? measured(row.metrics.reach)
            const brand = PLATFORM_BRAND[row.platform as SocialPlatform]
            const account = accountFor(row.accountId)
            const who =
              row.platform === UNATTRIBUTED
                ? t('unattributed')
                : account?.handle
                  ? `@${account.handle.replace(/^@/, '')}`
                  : account?.name ?? getPlatformDisplayName(row.platform)
            return (
              <li key={row.postId} className={i < top.length - 1 ? 'border-b border-rule' : undefined}>
                <button
                  type="button"
                  onClick={() => openPost(row.postId, row.platform)}
                  disabled={pendingId !== null}
                  title={t('openPost')}
                  className={`flex w-full items-stretch text-left transition-colors hover:bg-band focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40 disabled:cursor-wait${
                    pendingId === row.postId ? ' opacity-60' : ''
                  }`}
                >
                  <span className="flex w-[44px] shrink-0 items-center justify-center border-r border-rule font-mono text-[11px] text-[#8C857D] tabular-nums sm:w-[56px]">
                    {String(i + 1).padStart(2, '0')}
                  </span>

                  <span className="hidden w-[200px] shrink-0 items-center gap-2 border-r border-rule px-4 md:flex">
                    {brand && (
                      <Image src={brand.logo} alt="" width={14} height={14} className="shrink-0" />
                    )}
                    <span className="truncate font-sans text-[13px] text-ink">{who}</span>
                  </span>

                  <span className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-4 py-3">
                    <span className="line-clamp-1 font-sans text-[13px] leading-[19px] text-ink">
                      {row.text || t('untitled')}
                    </span>
                    {/* The account column folds into the line on a phone. */}
                    <span className="truncate font-mono text-[10px] text-ink-muted md:hidden">{who}</span>
                  </span>

                  <span className="hidden w-[96px] shrink-0 flex-col items-end justify-center gap-[2px] border-l border-rule px-4 sm:flex">
                    <span className="font-mono text-[12px] text-ink tabular-nums">
                      {impressions === null ? '—' : impressions.toLocaleString()}
                    </span>
                    <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                      {t('impr')}
                    </span>
                  </span>

                  <span className="hidden w-[84px] shrink-0 flex-col items-end justify-center gap-[2px] border-l border-rule px-4 sm:flex">
                    <span className="font-mono text-[12px] text-ink tabular-nums">
                      {row.engagement === null ? '—' : row.engagement.toLocaleString()}
                    </span>
                    <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                      {t('eng')}
                    </span>
                  </span>

                  {/* Wide screens only: two more columns would squeeze the
                      post text to nothing at laptop width. */}
                  <span className="hidden w-[84px] shrink-0 flex-col items-end justify-center gap-[2px] border-l border-rule px-4 xl:flex">
                    <span className="font-mono text-[12px] text-ink tabular-nums">
                      {formatCell(row.metrics.linkClicks)}
                    </span>
                    <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                      {t('links')}
                    </span>
                  </span>

                  <span className="hidden w-[84px] shrink-0 flex-col items-end justify-center gap-[2px] border-l border-rule px-4 xl:flex">
                    <span className="font-mono text-[12px] text-ink tabular-nums">
                      {formatCell(row.metrics.follows)}
                    </span>
                    <span className="font-mono text-[8px] tracking-[0.1em] text-[#8C857D]">
                      {t('follows')}
                    </span>
                  </span>

                  <span className="flex w-[92px] shrink-0 items-center gap-3 border-l border-rule px-3 sm:w-[220px] sm:px-4">
                    <span className="hidden h-[6px] flex-1 bg-band sm:block" aria-hidden>
                      <span
                        className="block h-full bg-flame"
                        style={{
                          width: `${peakRate > 0 ? ((row.rate as number) / peakRate) * 100 : 0}%`,
                        }}
                      />
                    </span>
                    <span className="ml-auto font-mono text-[12px] font-medium text-ink tabular-nums">
                      {formatRate(row.rate)}
                    </span>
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
