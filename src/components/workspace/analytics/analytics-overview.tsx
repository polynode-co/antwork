'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { AccountSeries } from '@/lib/metrics/account-series'
import { accountTable, type Finding, type OutcomeTile } from '@/lib/metrics/analytics-overview'
import { formatRate, type SlotHeatmap } from '@/lib/metrics/analytics-summary'
import { rowMetricValue } from '@/lib/metrics/key-metric'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { BOX, HeatmapGrid, SectionHead } from './analytics-cards'
import { BestNetwork } from './best-network'
import { DASH, PlatformLogo, useCompact } from './analytics-ui'
import { ByAccountTable, useExcludedText } from './by-account-table'
import { RankBar } from './charts'
import { DoMorePanel } from './do-more-panel'
import { MetricsPanel } from './metric-chart'
import { PostThumb, postTitle } from './post-thumb'
import { usePostPreview } from './use-post-preview'

const HEAD = 'font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-ink-muted'
const TOP_COLUMNS = 'grid-cols-[20px_minmax(0,1fr)_84px_64px_minmax(120px,170px)_48px]'

/**
 * All accounts, Analytics v3 (MgB71 in antwork.pen, 2026-11-11): the four
 * outcomes with the selected one charted per day, "Do more of this", every
 * account in one table with a total row, which network did best on posts
 * sent to several, the top posts, and when posts did best.
 */
export function AnalyticsOverview({
  tiles,
  accounts,
  seriesById,
  rows,
  days,
  heatmap,
  findings,
  workspaceId,
  onSelect,
}: {
  tiles: OutcomeTile[]
  accounts: PerformanceAccount[]
  seriesById: Map<string, AccountSeries>
  rows: PerformanceRow[]
  days: string[]
  heatmap: SlotHeatmap
  findings: Finding[]
  workspaceId: string
  onSelect: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v3')
  const excludedText = useExcludedText()
  const span = days.length

  const table = React.useMemo(() => accountTable(accounts, rows, seriesById, tiles), [accounts, rows, seriesById, tiles])
  // Followers across accounts, from each account's latest count.
  const followersNow = table.total.followers
  const counted = table.rows.filter((r) => r.followers !== null).length

  const notes = {
    followers: counted ? t('tiles.counted', { counted, total: table.rows.length }) : null,
    reach: table.total.excluded.length
      ? t('tiles.notAdded', { what: excludedText(table.total.excluded) })
      : null,
    engagement: t('tiles.engagementWhat'),
    savesShares: t('tiles.savesSharesWhat'),
  }

  return (
    <div className="flex w-full flex-col gap-8">
      <MetricsPanel tiles={tiles} followersNow={followersNow} days={days} own={false} notes={notes} />

      {rows.length > 0 && (
        <DoMorePanel findings={findings} workspaceId={workspaceId} layout="row" note={t('doMore.sub', { days: span })} />
      )}

      <ByAccountTable
        accounts={accounts}
        table={table}
        seriesById={seriesById}
        rows={rows}
        days={days}
        workspaceId={workspaceId}
        onSelect={onSelect}
      />

      <BestNetwork rows={rows} days={span} />

      {rows.length > 0 && (
        <div className="grid w-full gap-8 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-5">
          <TopPosts rows={rows} days={span} workspaceId={workspaceId} />
          <section className="flex min-w-0 flex-col gap-3">
            <SectionHead title={t('heatmap.title')} note={t('heatmap.sub')} />
            <div className={cn(BOX, 'p-4')}>
              <HeatmapGrid heatmap={heatmap} />
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

/** The window's five posts with the most engagement, as a table on desktop and a list on a phone. */
function TopPosts({ rows, days, workspaceId }: { rows: PerformanceRow[]; days: number; workspaceId: string }) {
  const t = useTranslations('analytics.v3.top')
  const tc = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const locale = useLocale()
  const preview = usePostPreview(workspaceId)
  const date = React.useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }), [locale])
  const published = (row: PerformanceRow) => (row.publishedAt ? date.format(new Date(row.publishedAt)) : DASH)
  // Raw counters need no peers: only a rate's floor reads the other rows.
  const views = (row: PerformanceRow) => rowMetricValue(row, 'impressions', rows) ?? rowMetricValue(row, 'reach', rows)

  const top = rows
    .filter((r) => r.engagement !== null)
    .sort((a, b) => (b.engagement as number) - (a.engagement as number))
    .slice(0, 5)
  const max = top[0]?.engagement ?? 0
  if (top.length === 0) return null

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead
        title={t('title')}
        note={<span className="hidden md:inline">{t('sub', { days })}</span>}
        actions={
          <Link
            href={`/workspace/${workspaceId}/posts` as never}
            className="inline-flex items-center gap-1 font-sans text-[13px] text-ink-soft hover:text-ink"
          >
            {t('allPosts')}
            <ChevronRight className="h-3 w-3" aria-hidden />
          </Link>
        }
      />

      <div className={cn(BOX, 'hidden overflow-x-auto md:block')}>
        <div className="min-w-[640px]" role="table">
          <div role="row" className={cn('grid items-center gap-x-4 border-b border-rule px-4 py-3', TOP_COLUMNS)}>
            <span role="columnheader" className={HEAD}>#</span>
            <span role="columnheader" className={HEAD}>{t('post')}</span>
            <span role="columnheader" className={HEAD}>{t('published')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('views')}</span>
            <span role="columnheader" className={HEAD}>{t('engagement')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('rate')}</span>
          </div>
          {top.map((row, i) => (
            <button
              key={row.postId}
              type="button"
              role="row"
              onClick={() => preview.open(row.postId, row.platform)}
              className={cn(
                'grid w-full cursor-pointer items-center gap-x-4 border-b border-rule px-4 py-2 text-left transition-colors last:border-b-0 hover:bg-band/60',
                TOP_COLUMNS,
              )}
            >
              <span role="cell" className="font-mono text-[11.5px] text-ink-muted">{i + 1}</span>
              <span role="cell" className="flex min-w-0 items-center gap-3">
                <PostThumb row={row} size={30} />
                <PlatformLogo platform={row.platform} size={13} />
                <span className="truncate font-sans text-[13.5px] text-ink">{postTitle(row, tc('untitled'))}</span>
              </span>
              <span role="cell" className="font-mono text-[11.5px] text-ink-soft">{published(row)}</span>
              <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink">{fmt(views(row))}</span>
              <span role="cell" className="flex items-center gap-3">
                <RankBar value={row.engagement} max={max} highlight={i === 0} />
                <span className="w-9 shrink-0 text-right font-mono text-[12px] tabular-nums text-ink">{fmt(row.engagement)}</span>
              </span>
              <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">
                {row.rate === null ? DASH : formatRate(row.rate)}
              </span>
            </button>
          ))}
        </div>
      </div>

      <ul className="flex flex-col border-t border-rule md:hidden">
        {top.map((row) => {
          const v = views(row)
          return (
            <li key={row.postId}>
              <button
                type="button"
                onClick={() => preview.open(row.postId, row.platform)}
                className="flex w-full cursor-pointer items-center gap-3 border-b border-rule py-2.5 text-left"
              >
                <PostThumb row={row} size={36} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <PlatformLogo platform={row.platform} size={12} />
                    <span className="truncate font-sans text-[13.5px] text-ink">{postTitle(row, tc('untitled'))}</span>
                  </span>
                  <span className="font-mono text-[11px] text-ink-muted">
                    {[published(row), v !== null ? t('viewsCount', { views: fmt(v) }) : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="font-mono text-[12.5px] tabular-nums text-ink">{fmt(row.engagement)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
