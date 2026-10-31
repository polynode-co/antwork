'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, FileText, Settings } from 'lucide-react'
import type { SocialAccount, ScheduledPost, PlatformMetrics } from '@/types/database'
import { cn } from '@/lib/utils'
import { getImageUrl } from '@/lib/image-utils'
import { accountInitials } from '@/lib/socials/account-initials'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { AccountHealthPill } from '@/components/socials/account-health-pill'
import {
  AppEmptyState,
  Panel,
  PanelHeader,
  StatusChip,
  rowClass,
  type PostStatus,
} from '@/components/ui/app-surface'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import {
  formatMetricNumber,
  getPostOverallStatus,
} from '@/components/posts/shared/table-utils'
import { FIELD_LABEL, META_TEXT } from '@/components/ui/text-styles'
import { accountSubtitle } from '@/lib/platforms/display-handle'

interface AccountStats {
  total: number
  published: number
  scheduled: number
  draft: number
  failed: number
}

interface SocialAccountDetailProps {
  account: SocialAccount
  posts: ScheduledPost[]
  stats: AccountStats
  workspaceId: string
  locale: string
}

const RECENT_POSTS = 10

/**
 * `getPostOverallStatus` speaks the platform's language — a published post is
 * `success`. The status chip and the stat tiles speak the reader's.
 */
const STATUS: Record<ReturnType<typeof getPostOverallStatus>, PostStatus> = {
  success: 'published',
  scheduled: 'scheduled',
  draft: 'draft',
  failed: 'failed',
  pending_approval: 'pending_approval',
  unknown: 'unknown',
}

/** The dot that ties a counter to the chips in the list under it. */
const STAT_DOT: Record<string, string> = {
  total: 'bg-ink',
  published: 'bg-ok',
  scheduled: 'bg-info',
  draft: 'bg-[#8C857D]',
  failed: 'bg-danger',
}

/**
 * One connected account: who it is, whether it can still publish, what it has
 * posted.
 *
 * Rebuilt on the workspace kit. It was the last page in the app still drawing
 * shadcn `Badge`/`Button`/`Avatar` on the Tailwind default palette — grey
 * cards, a green `bg-green-100` health badge, and post status pills in
 * `bg-green-900/30 text-green-300`, which are dark-theme tints left over from
 * a redesign the rest of the app finished. Next to /posts or /analytics it read
 * as a different product.
 *
 * Nothing here is a second source of truth: the counters come from the same
 * `getPostOverallStatus` the posts tabs use, and a row opens the same
 * `PostPreviewModal` that /posts, /calendar and the analytics panel open.
 */
export function SocialAccountDetail({
  account,
  posts,
  stats,
  workspaceId,
  locale,
}: SocialAccountDetailProps) {
  const t = useTranslations('socials.accountDetail')
  const tPosts = useTranslations('socials.accountDetail.recentPosts')
  const tStats = useTranslations('socials.accountDetail.stats')
  const tStatus = useTranslations('posts.status')

  const [preview, setPreview] = React.useState<ScheduledPost | null>(null)

  const brand = PLATFORM_BRAND[account.platform as SocialPlatform]
  const profileImageUrl = account.profileImageUrl ? getImageUrl(account.profileImageUrl) : null
  // Platforms whose CDNs reject the Next.js image optimizer's fetch.
  const unoptimized = ['tiktok', 'instagram', 'facebook'].includes(account.platform)
  const handle = accountSubtitle(account)

  // The route already sorts newest first; this is only the cut.
  const recent = posts.slice(0, RECENT_POSTS)

  const formatDateTime = (date: string | Date | undefined) => {
    if (!date) return '—'
    const d = typeof date === 'string' ? new Date(date) : date
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const metricsFor = (post: ScheduledPost) => {
    const platformMetrics = post.platformMetrics?.[
      account.platform as keyof NonNullable<ScheduledPost['platformMetrics']>
    ] as PlatformMetrics | undefined
    return platformMetrics?.metrics
  }

  const tiles = [
    { key: 'total', label: tStats('totalPosts'), value: stats.total },
    { key: 'published', label: tStats('published'), value: stats.published },
    { key: 'scheduled', label: tStats('scheduled'), value: stats.scheduled },
    { key: 'draft', label: tStats('drafts'), value: stats.draft },
    { key: 'failed', label: tStats('failed'), value: stats.failed },
  ]

  return (
    <>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 font-sans text-[12px] min-w-0">
        <Link
          href={`/${locale}/workspace/${workspaceId}/connections`}
          className="flex items-center gap-1.5 text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('backToSocials')}
        </Link>
        <span className="text-ink-faint">/</span>
        <span className="text-ink font-medium truncate">{account.accountName}</span>
      </div>

      {/* Identity */}
      <header className="flex items-center gap-4 flex-wrap pb-6 border-b border-rule">
        <span className="relative shrink-0">
          <span className="flex items-center justify-center w-14 h-14 overflow-hidden bg-band border-[1.5px] border-ink rounded-[4px]">
            {profileImageUrl ? (
              <Image
                src={profileImageUrl}
                alt=""
                width={56}
                height={56}
                unoptimized={unoptimized}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-sans text-[18px] font-bold text-ink-muted">
                {accountInitials(account.accountName)}
              </span>
            )}
          </span>
          {brand && (
            <span className="absolute -bottom-1.5 -right-1.5 flex items-center justify-center w-6 h-6 bg-paper border-[1.5px] border-ink rounded-[4px]">
              <Image
                src={brand.logo}
                alt={brand.name}
                width={13}
                height={13}
                className="w-[13px] h-[13px] object-contain"
                unoptimized
              />
            </span>
          )}
        </span>

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink truncate">
              {account.accountName}
            </h1>
            <AccountHealthPill status={account.tokenHealthStatus} />
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-ink-muted min-w-0">
            {handle && <span className="truncate">{handle}</span>}
            {handle && account.accountType && <span aria-hidden>·</span>}
            {account.accountType && <span>{t(`accountType.${account.accountType}`)}</span>}
          </div>
        </div>

        <div className="flex items-center gap-2 ml-auto shrink-0">
          <Link
            href={`/${locale}/workspace/${workspaceId}/connections`}
            className={raisedButtonClass('neutral', 'sm')}
          >
            <Settings className="w-3.5 h-3.5" />
            {t('manage')}
          </Link>
        </div>
      </header>

      {/* Counters. Every one of these read 0 until the query behind them was
          fixed — they were filtering on `platforms`, a field the single-account
          migration deleted. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {tiles.map((tile) => (
          <div
            key={tile.key}
            className="flex flex-col gap-2 rounded-[4px] border-[1.5px] border-ink bg-paper p-[17px] shadow-[0_3px_0_0_theme(colors.lift)]"
          >
            <span className="flex items-center gap-2">
              <span
                className={cn('w-1.5 h-1.5 rounded-full shrink-0', STAT_DOT[tile.key])}
                aria-hidden
              />
              <span className={FIELD_LABEL}>
                {tile.label}
              </span>
            </span>
            <span
              className={cn(
                'font-sans text-[30px] font-bold leading-[30px] tracking-[-0.02em] tabular-nums',
                tile.key === 'failed' && tile.value > 0 ? 'text-danger' : 'text-ink'
              )}
            >
              {tile.value.toLocaleString(locale)}
            </span>
          </div>
        ))}
      </div>

      {/* Recent posts. The voice-profile card that used to sit beside this went
          with the stored profile — nothing writes `voiceAnalysis` any more, so
          it would have shown a frozen snapshot forever. */}
      <Panel className="rounded-[4px] overflow-hidden">
        <PanelHeader
          title={tPosts('title')}
          count={recent.length > 0 ? recent.length : undefined}
          actions={
            posts.length > recent.length ? (
              <Link
                href={`/${locale}/workspace/${workspaceId}/posts?accountId=${account.id}`}
                className="font-sans text-[12px] font-semibold text-flame hover:underline"
              >
                {tPosts('viewAll')}
              </Link>
            ) : undefined
          }
        />

        {recent.length === 0 ? (
          <AppEmptyState icon={FileText} title={tPosts('empty')} />
        ) : (
          <div className="flex flex-col">
            {recent.map((post) => {
              const status = STATUS[getPostOverallStatus(post)]
              const metrics = metricsFor(post)
              const when =
                status === 'draft'
                  ? formatDateTime(post.updatedAt ?? post.createdAt)
                  : formatDateTime(post.publishedAt ?? post.scheduledFor)

              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setPreview(post)}
                  className={rowClass(
                    'w-full items-start gap-4 hover:bg-band focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40'
                  )}
                >
                  <span className="flex flex-col gap-2 min-w-0 flex-1">
                    <span className="flex items-center gap-2.5 flex-wrap">
                      <StatusChip status={status} label={tStatus(status)} />
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {when}
                      </span>
                    </span>
                    <span className="font-sans text-[13px] leading-[1.55] text-ink line-clamp-2 text-left">
                      {post.content?.text || tPosts('untitled')}
                    </span>
                  </span>

                  {metrics && (
                    <span className="hidden sm:flex shrink-0 items-center gap-4 pt-[3px]">
                      {(
                        [
                          ['impr', metrics.impressions],
                          ['likes', metrics.likes],
                          ['comments', metrics.comments],
                          ['shares', metrics.shares],
                        ] as const
                      )
                        .filter(([, value]) => (value ?? 0) > 0)
                        .map(([key, value]) => (
                          <span key={key} className="flex flex-col items-end gap-[2px] w-[52px]">
                            <span className="font-mono text-[13px] font-semibold text-ink tabular-nums">
                              {formatMetricNumber(value as number)}
                            </span>
                            <span className={META_TEXT}>
                              {tPosts(`metrics.${key}`)}
                            </span>
                          </span>
                        ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </Panel>

      {preview && (
        <PostPreviewModal
          post={preview}
          socialAccounts={[account]}
          open
          onOpenChange={(open) => !open && setPreview(null)}
        />
      )}
    </>
  )
}
