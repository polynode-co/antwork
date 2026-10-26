'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Play } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { mediaDisplayUrl, seekToPosterFrame } from '@/lib/media/media-display'
import type { BestPost } from '@/lib/metrics/analytics-overview'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { rowMetricValue, type KeyMetric } from '@/lib/metrics/key-metric'
import { AnalyticsPanel, PlatformLogo, reuseHref, useCompact, useMetricLabel, useShortDate } from './analytics-ui'

/** Tints for a post with no image, one per network, from the frame. */
const TINT: Record<string, string> = {
  instagram: '#FFE3CF',
  pinterest: '#F1E4E4',
  youtube: '#E6E2DA',
  x: '#E9EEF3',
  linkedin: '#E4ECF3',
  tiktok: '#EDE7F0',
  facebook: '#E6EAF3',
  threads: '#ECE8E2',
}

/** The counters worth a line under a card, after the one it was judged by. */
const STAT_ORDER: readonly KeyMetric[] = ['saves', 'shares', 'linkClicks', 'follows', 'impressions', 'watchTimeSeconds', 'engagement']

/**
 * The window's standout posts, each with the reason it stands out measured
 * against its OWN account's average (see `whyVsOwnAverage`), and a link that
 * starts a new draft from it.
 */
export function BestPosts({ posts, workspaceId }: { posts: BestPost[]; workspaceId: string }) {
  const t = useTranslations('analytics.v2.best')
  const tFormat = useTranslations('analytics.v2.format')
  const fmt = useCompact()
  const label = useMetricLabel()
  const shortDate = useShortDate()

  if (posts.length === 0) return null

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')}>
      <div className="grid grid-cols-1 gap-px bg-rule sm:grid-cols-2 lg:grid-cols-4">
        {posts.map((post) => {
          const { row } = post
          const why =
            post.why.kind === 'multiple'
              ? t('multiple', { multiple: post.why.multiple.toFixed(1), metric: label(post.metric, undefined, true) })
              : t('most', { metric: label(post.metric, undefined, true) })
          const stats = [post.metric, ...STAT_ORDER.filter((m) => m !== post.metric)]
            .map((m) => ({ m, v: rowMetricValue(row, m) }))
            .filter((s) => s.v !== null && s.v > 0)
            .slice(0, 3)
            .map(({ m, v }) =>
              m === 'follows'
                ? t('followsStat', { count: v as number })
                : `${fmt(v, m)} ${label(m, m === 'impressions' ? row.metrics.impressions.basis : undefined, true)}`,
            )
          return (
            <article key={row.postId} className="flex min-w-0 flex-col gap-2.5 bg-paper p-4">
              <div
                className="relative flex h-[120px] items-start justify-between overflow-hidden p-2.5"
                style={{ backgroundColor: TINT[row.platform] ?? '#EEE9E1' }}
              >
                <Thumb row={row} />
                <span className="relative flex h-6 w-6 items-center justify-center bg-paper/90">
                  <PlatformLogo platform={row.platform} size={16} />
                </span>
                <span className="relative bg-ink px-2 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] text-white">
                  {why}
                </span>
              </div>
              <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted">
                {[row.format ? tFormat(row.format) : null, row.publishedAt ? shortDate(row.publishedAt) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {hasMedia(row) && (
                <p className="line-clamp-2 font-sans text-[14px] font-medium leading-[1.35] text-ink">
                  {row.text || t('untitled')}
                </p>
              )}
              {stats.length > 0 && <p className="font-sans text-[12px] text-ink-soft">{stats.join(' · ')}</p>}
              <Link
                href={reuseHref(workspaceId, row.postId) as never}
                className="mt-auto inline-flex items-center gap-1.5 self-start font-mono text-[10px] uppercase tracking-[0.08em] text-flame hover:underline"
              >
                {t('draft')}
                <ArrowRight size={12} aria-hidden />
              </Link>
            </article>
          )
        })}
      </div>
    </AnalyticsPanel>
  )
}

function hasMedia(row: PerformanceRow): boolean {
  return Boolean(row.imageUrl || row.videoUrl)
}

/**
 * What fills the tile. An image is shown as is; a video has no stored
 * thumbnail, so the tile draws a frame of the file itself. A text post has
 * nothing to show but its words, so they move up into the tile instead of
 * leaving an empty box above them. A file that fails to load (an expired
 * platform CDN link on an imported post) falls back to the plain tint.
 */
function Thumb({ row }: { row: PerformanceRow }) {
  const t = useTranslations('analytics.v2.best')
  const [failed, setFailed] = React.useState(false)
  const fail = React.useCallback(() => setFailed(true), [])

  if (!hasMedia(row)) {
    return (
      <p className="absolute inset-x-2.5 bottom-2.5 line-clamp-3 font-sans text-[14px] font-medium leading-[1.35] text-ink">
        {row.text || t('untitled')}
      </p>
    )
  }
  if (failed) return null
  if (row.imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={mediaDisplayUrl(row.imageUrl)}
        alt=""
        loading="lazy"
        onError={fail}
        className="absolute inset-0 h-full w-full object-cover"
      />
    )
  }
  return (
    <>
      <video
        src={mediaDisplayUrl(row.videoUrl as string)}
        preload="metadata"
        muted
        playsInline
        onLoadedMetadata={seekToPosterFrame}
        onError={fail}
        className="absolute inset-0 h-full w-full object-cover"
      />
      <span className="absolute bottom-2.5 left-2.5 flex h-6 w-6 items-center justify-center bg-ink/80 text-white">
        <Play size={12} fill="currentColor" aria-hidden />
      </span>
    </>
  )
}
