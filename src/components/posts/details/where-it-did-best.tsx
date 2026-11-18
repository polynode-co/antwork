'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { assemblePerformance } from '@/lib/metrics/performance-core'
import { compareVersions } from '@/lib/metrics/version-comparison'
import { formatRate } from '@/lib/metrics/analytics-summary'
import { DASH, PlatformLogo, useCompact } from '@/components/workspace/analytics/analytics-ui'
import { RankBar } from '@/components/workspace/analytics/charts'
import { formatList } from './post-view'

const ALL_TIME = { from: new Date(0), to: new Date(8.64e15) }
const COLUMNS = 'grid-cols-[minmax(0,1fr)_minmax(80px,140px)_56px_56px_48px]'
const HEAD = 'font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-ink-muted'

/**
 * "Where it did best": a post with a version per network, its published
 * versions ranked side by side (`compareVersions`, the ranking MCP
 * `get_performance(post_id)` and the API return as `versions`).
 *
 * Built from the versions this page already holds, with their stored metrics:
 * no read of its own. Renders nothing for a post on one network, or until two
 * versions have numbers.
 */
export function WhereItDidBest({
  workspaceId,
  current,
  versions,
  accounts,
}: {
  workspaceId: string
  current: ScheduledPost
  versions: ScheduledPost[]
  accounts: SocialAccount[]
}) {
  const t = useTranslations('posts.details.didBest')
  const locale = useLocale()
  const fmt = useCompact()

  const comparison = React.useMemo(() => {
    if (!current.campaignId) return null
    const published = versions.filter((v) => v.status === 'published')
    if (published.length < 2) return null
    return compareVersions(assemblePerformance(published, accounts, ALL_TIME).rows, current.campaignId)
  }, [current.campaignId, versions, accounts])

  if (!comparison || !comparison.rankedBy) return null

  const name = (platform: string) => getPlatformDisplayName(platform)
  const fields = formatList(
    locale,
    comparison.comparedOn.map((f) => t(`fields.${f}` as 'fields.likes')),
  )
  const max = comparison.versions[0]?.score ?? 0
  const headline = comparison.tie
    ? t('tie', { a: name(comparison.versions[0].platform), b: name(comparison.versions[1].platform) })
    : comparison.winner && comparison.runnerUp
      ? comparison.ratio !== null
        ? t('winner', { platform: name(comparison.winner.platform), ratio: comparison.ratio, runnerUp: name(comparison.runnerUp.platform) })
        : t('winnerAlone', { platform: name(comparison.winner.platform), runnerUp: name(comparison.runnerUp.platform) })
      : null

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h2>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted text-right">
          {t('rankedOn', { fields })}
        </span>
      </div>
      <div className="flex flex-col bg-white border border-rule rounded-[6px]">
        {headline && <p className="px-4 pt-3.5 pb-3 font-sans text-[13.5px] font-medium text-ink border-b border-rule">{headline}</p>}
        <div className="overflow-x-auto">
          <div className="min-w-[420px]" role="table">
            <div role="row" className={cn('grid items-center gap-x-3 border-b border-rule px-4 py-2', COLUMNS)}>
              <span role="columnheader" className={HEAD}>{t('network')}</span>
              <span role="columnheader" className={HEAD}>{comparison.rankedBy === 'views' ? t('fields.views') : t('score')}</span>
              <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('share')}</span>
              <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('fields.views')}</span>
              <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('rate')}</span>
            </div>
            {comparison.versions.map((v) => {
              const isCurrent = v.postId === current.id
              return (
                <Link
                  key={`${v.postId}:${v.platform}`}
                  href={`/workspace/${workspaceId}/posts/${v.postId}`}
                  replace
                  role="row"
                  aria-current={isCurrent ? 'page' : undefined}
                  className={cn(
                    'grid items-center gap-x-3 border-b border-rule px-4 py-2 last:border-b-0 transition-colors hover:bg-band/60',
                    COLUMNS,
                    isCurrent && 'bg-band/40',
                  )}
                >
                  <span role="cell" className="flex min-w-0 items-center gap-2">
                    <span className="w-4 font-mono text-[11px] text-ink-muted">{v.rank ?? DASH}</span>
                    <PlatformLogo platform={v.platform} size={14} />
                    <span className="truncate font-sans text-[13px] text-ink">{name(v.platform)}</span>
                  </span>
                  <span role="cell" className="flex items-center gap-2">
                    {v.score === null ? (
                      <span className="font-sans text-[12px] text-ink-muted">{t('noNumbers')}</span>
                    ) : (
                      <>
                        <RankBar value={v.score} max={max} highlight={v.rank === 1 && !comparison.tie} />
                        <span className="w-10 shrink-0 text-right font-mono text-[12px] tabular-nums text-ink">{fmt(v.score)}</span>
                      </>
                    )}
                  </span>
                  <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">
                    {v.share === null ? DASH : `${v.share}%`}
                  </span>
                  <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">{fmt(v.views)}</span>
                  <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">
                    {v.rate === null ? DASH : formatRate(v.rate)}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
        <p className="px-4 py-2.5 border-t border-rule font-sans text-[12px] leading-[1.5] text-ink-muted">{t('note')}</p>
      </div>
    </section>
  )
}
