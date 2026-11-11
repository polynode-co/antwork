'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import type { AccountSeries } from '@/lib/metrics/account-series'
import { formatAverages, outcomeTiles } from '@/lib/metrics/analytics-overview'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { keyMetricFor, rowMetricValue, type KeyMetric } from '@/lib/metrics/key-metric'
import type { PerformanceRow } from '@/lib/metrics/performance'
import type { PostFormat } from '@/lib/metrics/post-format'
import { ChartCard, HeatmapGrid, Legend } from './analytics-cards'
import { DASH, keyMetricBasis, useCompact, useMetricLabel, useShortDate } from './analytics-ui'
import { ChartTip, INK, RankBar, TipRow } from './charts'
import { MetricsPanel } from './metric-chart'
import { PostThumb, postTitle } from './post-thumb'
import { usePostPreview } from './use-post-preview'

/** One colour per format, the same in every chart on the page. */
const FORMAT_COLOR: Record<PostFormat, string> = {
  carousel: INK,
  video: '#8C857D',
  image: '#C9C3B8',
  text: '#E2DDD3',
}
const FORMATS: PostFormat[] = ['carousel', 'video', 'image', 'text']

/**
 * One account, in the v3 style of the all-accounts view (MgB71): its four
 * outcomes with the selected one charted per day, engagement per post by
 * format, what each format earns, when posts did best, and every post with
 * its numbers as bars. Per-network designs replace this view later.
 */
export function AccountAnalytics({
  platform,
  rows,
  series,
  days,
  previousLength,
  workspaceId,
  onExport,
}: {
  platform: string
  rows: PerformanceRow[]
  series: AccountSeries | undefined
  days: string[]
  previousLength: number
  workspaceId: string
  onExport: () => void
}) {
  const t = useTranslations('analytics.v2.c')
  const tf = useTranslations('analytics.v2.format')
  const tt = useTranslations('analytics.v2.timing')
  const fmt = useCompact()
  const label = useMetricLabel()
  const shortDate = useShortDate()
  const preview = usePostPreview(workspaceId)
  const [barHover, setBarHover] = React.useState<number | null>(null)
  const [formatHover, setFormatHover] = React.useState<PostFormat | null>(null)

  const tiles = React.useMemo(
    () => (series ? outcomeTiles([series], { current: days.length, previous: previousLength }) : []),
    [series, days.length, previousLength],
  )
  const followersNow = series?.followers?.current ?? null

  const byDate = React.useMemo(
    () => [...rows].sort((a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? '')),
    [rows],
  )
  const formats = FORMATS.filter((f) => rows.some((r) => r.format === f))
  // One format only: no comparison to colour, so every bar is the accent.
  const colorOf = (f: PostFormat | undefined) => (formats.length <= 1 ? INK : f ? FORMAT_COLOR[f] : '#C9C3B8')
  const maxEngagement = Math.max(0, ...rows.map((r) => r.engagement ?? 0))

  // Saves where the network counts them, else the account's own key metric.
  const formatMetric: KeyMetric =
    rows.some((r) => rowMetricValue(r, 'saves') !== null) ? 'saves' : (keyMetricFor(platform, rows) ?? 'engagement')
  const averages = formatAverages(rows, formatMetric)
  const avgMax = averages[0]?.average ?? 0
  const heatmap = React.useMemo(() => buildSlotHeatmap(rows), [rows])

  // The posts table: views or impressions, engagement, saves, where measured.
  const reachField = (['impressions', 'reach'] as const).find((f) => rows.some((r) => rowMetricValue(r, f) !== null))
  const columns: Array<{ key: KeyMetric; label: string }> = [
    ...(reachField ? [{ key: reachField as KeyMetric, label: label(reachField, keyMetricBasis(platform, reachField)) }] : []),
    { key: 'engagement', label: label('engagement') },
    ...(rows.some((r) => rowMetricValue(r, 'saves') !== null) ? [{ key: 'saves' as KeyMetric, label: label('saves') }] : []),
  ]
  const [sortKey, setSortKey] = React.useState<KeyMetric | 'date'>('engagement')
  const [showAll, setShowAll] = React.useState(false)
  const sorted = [...rows].sort((a, b) =>
    sortKey === 'date'
      ? (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '')
      : (rowMetricValue(b, sortKey) ?? -1) - (rowMetricValue(a, sortKey) ?? -1),
  )
  const shown = showAll ? sorted : sorted.slice(0, 5)
  const maxOf = (key: KeyMetric) => Math.max(0, ...rows.map((r) => rowMetricValue(r, key) ?? 0))

  return (
    <div className="flex w-full flex-col gap-8">
      <MetricsPanel tiles={tiles} followersNow={followersNow} days={days} own />

      <div className="grid w-full gap-4 xl:grid-cols-[minmax(0,1fr)_340px_340px]">
        <ChartCard
          title={t('engagementPerPost')}
          actions={formats.length > 1 ? <Legend items={formats.map((f) => ({ label: tf(f), color: FORMAT_COLOR[f] }))} /> : undefined}
        >
          {maxEngagement > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="relative flex h-[190px] w-full items-end justify-around gap-1.5" onMouseLeave={() => setBarHover(null)}>
                {barHover !== null && byDate[barHover] && (
                  <ChartTip left={((barHover + 0.5) / byDate.length) * 100}>
                    <span className="line-clamp-2 font-medium text-ink">{postTitle(byDate[barHover], t('untitled'))}</span>
                    <span className="text-ink-soft">
                      {[byDate[barHover].format ? tf(byDate[barHover].format as PostFormat) : null, byDate[barHover].publishedAt ? shortDate(byDate[barHover].publishedAt as string) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <TipRow label={label('engagement')} value={fmt(byDate[barHover].engagement)} />
                  </ChartTip>
                )}
                {byDate.map((r, i) => (
                  <button
                    key={r.postId}
                    type="button"
                    onMouseEnter={() => setBarHover(i)}
                    onClick={() => preview.open(r.postId, r.platform)}
                    aria-label={postTitle(r, t('untitled'))}
                    className={cn('cursor-pointer min-w-[4px] max-w-[40px] flex-1 rounded-t-[3px] transition-opacity', barHover !== null && barHover !== i && 'opacity-40')}
                    style={{
                      height: r.engagement === null ? 3 : `${Math.max(2, (r.engagement / maxEngagement) * 100)}%`,
                      background: r.engagement === null ? '#EDE8DF' : colorOf(r.format),
                    }}
                  />
                ))}
              </div>
              <div className="flex justify-between font-sans text-[12px] text-ink-faint">
                <span>{days[0] ? shortDate(days[0]) : ''}</span>
                <span>{days.length ? shortDate(days[days.length - 1]) : ''}</span>
              </div>
            </div>
          ) : (
            <p className="font-sans text-[13px] text-ink-soft">{t('noPosts')}</p>
          )}
        </ChartCard>

        <ChartCard title={t('perFormat', { metric: label(formatMetric, keyMetricBasis(platform, formatMetric)) })}>
          {averages.length ? (
            <ul className="flex flex-col gap-4">
              {averages.map((a) => (
                <li
                  key={a.format}
                  onMouseEnter={() => setFormatHover(a.format)}
                  onMouseLeave={() => setFormatHover(null)}
                  className={cn('flex cursor-pointer flex-col gap-1.5 transition-opacity', formatHover && formatHover !== a.format && 'opacity-40')}
                >
                  <span className="flex justify-between font-sans text-[13px]">
                    <span className="text-ink">
                      {tf(a.format)}
                      {formatHover === a.format && <span className="text-ink-soft"> · {t('postsCount', { count: a.posts })}</span>}
                    </span>
                    <span className="font-mono text-[12px] tabular-nums text-ink">{fmt(a.average >= 10 ? Math.round(a.average) : a.average)}</span>
                  </span>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1EDE5]">
                    <div className="h-full rounded-full" style={{ width: `${avgMax > 0 ? (a.average / avgMax) * 100 : 0}%`, background: colorOf(a.format) }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-sans text-[13px] text-ink-soft">{t('noPosts')}</p>
          )}
        </ChartCard>

        <ChartCard title={tt('cTitle')}>
          <HeatmapGrid heatmap={heatmap} />
        </ChartCard>
      </div>

      <ChartCard
        title={t('postsTitle')}
        actions={
          <>
            <label className={flatButtonClass('neutral', 'xs', 'cursor-pointer')}>
              <span className="text-ink-soft">{t('sortBy')}</span>
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as KeyMetric | 'date')}
                className="cursor-pointer bg-transparent font-medium outline-none"
              >
                {columns.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
                <option value="date">{t('sortDate')}</option>
              </select>
            </label>
            {rows.length > 0 && (
              <button type="button" onClick={onExport} className={flatButtonClass('neutral', 'xs')}>
                <Download size={13} aria-hidden />
                {t('export')}
              </button>
            )}
          </>
        }
      >
        {rows.length === 0 ? (
          <p className="font-sans text-[13px] text-ink-soft">{t('noPosts')}</p>
        ) : (
          <div className="flex w-full flex-col">
            <div
              className="grid items-center gap-4 border-b border-rule pb-2 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted"
              style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${columns.length}, minmax(120px,200px))` }}
            >
              <span>{t('post')}</span>
              {columns.map((c) => (
                <span key={c.key}>{c.label}</span>
              ))}
            </div>
            {shown.map((r) => (
              <button
                key={r.postId}
                type="button"
                onClick={() => preview.open(r.postId, r.platform)}
                disabled={preview.pendingId === r.postId}
                className="grid cursor-pointer items-center gap-4 border-b border-rule py-2.5 text-left last:border-b-0 hover:bg-band/60"
                style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${columns.length}, minmax(120px,200px))` }}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <PostThumb row={r} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-sans text-[13.5px] text-ink">{postTitle(r, t('untitled'))}</span>
                    <span className="font-sans text-[12px] text-ink-soft">
                      {[r.format ? tf(r.format) : null, r.publishedAt ? shortDate(r.publishedAt) : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </span>
                {columns.map((c) => {
                  const v = rowMetricValue(r, c.key)
                  return (
                    <span key={c.key} className="flex items-center gap-2.5">
                      <RankBar value={v} max={maxOf(c.key)} highlight className="h-2" />
                      <span className={cn('w-10 shrink-0 text-right font-mono text-[12px] tabular-nums', v === null ? 'text-ink-faint' : 'text-ink')}>
                        {v === null ? DASH : fmt(v, c.key)}
                      </span>
                    </span>
                  )
                })}
              </button>
            ))}
            {rows.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="flex cursor-pointer items-center gap-1 pt-3 font-sans text-[13px] font-medium text-ink-soft hover:text-ink"
              >
                {showAll ? t('showFewer') : t('showAll', { count: rows.length })}
                <ChevronDown size={14} className={cn('transition-transform', showAll && 'rotate-180')} aria-hidden />
              </button>
            )}
          </div>
        )}
      </ChartCard>
      {preview.modal}
    </div>
  )
}
