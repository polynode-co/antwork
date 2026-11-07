'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Plug } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { OutcomeTile, TileKey, TilePart } from '@/lib/metrics/analytics-overview'
import type { SlotHeatmap } from '@/lib/metrics/analytics-summary'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { ChartCard, DeltaBadge, HeatmapCard, KpiCards, Legend, toneOf } from './analytics-cards'
import { accountTabLabel } from './account-tabs'
import { DASH, formatSigned, PlatformLogo, useCompact, useShortDate } from './analytics-ui'
import { RankBar, SERIES_COLORS, Sparkline, StackedBars, type StackColumn } from './charts'
import { MetricChartCard, useKpis } from './metric-chart'
import { PostThumb, postTitle } from './post-thumb'
import { usePostPreview } from './use-post-preview'

/**
 * All accounts, design C (2026-11-07): four scorecards, the selected one as
 * a big chart, where followers and engagement came from, when posts did best,
 * every account as a card, and the top posts. Charts first, little text.
 */
export function AnalyticsOverview({
  tiles,
  accounts,
  seriesById,
  rows,
  days,
  heatmap,
  workspaceId,
  onSelect,
}: {
  tiles: OutcomeTile[]
  accounts: PerformanceAccount[]
  seriesById: Map<string, AccountSeries>
  rows: PerformanceRow[]
  days: string[]
  heatmap: SlotHeatmap
  workspaceId: string
  onSelect: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const preview = usePostPreview(workspaceId)
  const [tileKey, setTileKey] = React.useState<TileKey>('followers')
  const dayLabels = React.useMemo(() => days.map((d) => shortDate(d)), [days, shortDate])

  // Followers across accounts, from each account's latest count.
  const followersNow = React.useMemo(() => {
    const counts = accounts.map((a) => seriesById.get(a.id)?.followers?.current ?? null).filter((v): v is number => v !== null)
    return counts.length ? counts.reduce((s, v) => s + v, 0) : null
  }, [accounts, seriesById])
  const kpis = useKpis(tiles, followersNow, false)

  // One colour per account, in the account order, whatever chart it is in.
  const colorOf = React.useCallback(
    (accountId: string) => SERIES_COLORS[Math.max(0, accounts.findIndex((a) => a.id === accountId)) % SERIES_COLORS.length],
    [accounts],
  )
  const nameOf = (accountId: string) => {
    const a = accounts.find((x) => x.id === accountId)
    return a ? accountTabLabel(a) : ''
  }

  // Per week (per day in a window of a week or less), counted back from the
  // last day so the newest bar is a full week; stacked by account.
  const step = days.length <= 7 ? 1 : 7
  const weekly = (parts: TilePart[]): StackColumn[] => {
    const spans: Array<[number, number]> = []
    for (let end = days.length; end > 0; end -= step) spans.unshift([Math.max(0, end - step), end])
    return spans.map(([start, end]) => {
      const label = shortDate(days[start])
      return {
        label,
        partial: step > 1 && end - start < step,
        title: end - start > 1 ? `${label} – ${shortDate(days[end - 1])}` : label,
        parts: parts.map((p) => {
          const slice = p.pair.current.slice(start, end).filter((v): v is number => v !== null)
          return { id: p.accountId, value: slice.length ? slice.reduce((sum, v) => sum + v, 0) : null }
        }),
      }
    })
  }
  const engagementParts = tiles.find((x) => x.key === 'engagement')?.parts ?? []
  const followerParts = (tiles.find((x) => x.key === 'followers')?.parts ?? []).filter((p) =>
    p.pair.current.some((v) => v !== null),
  )

  const weeklyCard = (title: string, parts: TilePart[]) => (
    <ChartCard
      title={title}
      actions={
        <Legend
          items={parts.map((p) => ({
            id: p.accountId,
            label: nameOf(p.accountId),
            color: colorOf(p.accountId),
            platform: p.platform,
          }))}
        />
      }
    >
      {parts.length ? (
        <StackedBars
          columns={weekly(parts)}
          colorOf={colorOf}
          format={(v) => fmt(v)}
          totalLabel={t('total')}
          nameOf={(id) => {
            const a = accounts.find((x) => x.id === id)
            return a ? (
              <span className="flex min-w-0 items-center gap-1">
                <PlatformLogo platform={a.platform} size={11} />
                <span className="truncate">{accountTabLabel(a)}</span>
              </span>
            ) : (
              id
            )
          }}
        />
      ) : (
        <p className="font-sans text-[13px] text-ink-soft">{t('chartEmpty')}</p>
      )}
    </ChartCard>
  )

  const top = rows
    .filter((r) => r.engagement !== null)
    .sort((a, b) => (b.engagement as number) - (a.engagement as number))
    .slice(0, 5)
  const topMax = top[0]?.engagement ?? 0

  return (
    <div className="flex w-full flex-col gap-6">
      <KpiCards kpis={kpis} selected={tileKey} onSelect={(k) => setTileKey(k as TileKey)} days={days} />

      <MetricChartCard tiles={tiles} selected={tileKey} onSelect={setTileKey} followersNow={followersNow} days={days} own={false} />

      <div className="grid w-full gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        {weeklyCard(step === 1 ? t('engagementPerDay') : t('engagementPerWeek'), engagementParts)}
        <HeatmapCard heatmap={heatmap} />
      </div>

      {weeklyCard(step === 1 ? t('followersPerDay') : t('followersPerWeek'), followerParts)}

      <div className="grid w-full grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {accounts.map((a) => {
          const s = seriesById.get(a.id)
          const count = s?.followers?.current ?? null
          const gains = s?.followerGains.current ?? []
          const net = gains.some((v) => v !== null) ? gains.reduce<number>((sum, v) => sum + (v ?? 0), 0) : null
          const byDay = new Map((s?.followers?.points ?? []).map((p) => [p.date, p.followers]))
          const spark = days.map((d) => byDay.get(d) ?? null)
          return (
            <div key={a.id} className="relative flex min-w-0 flex-col gap-2 rounded-xl border border-rule bg-white p-4 transition-colors hover:border-[#D8D3C9]">
              <button type="button" onClick={() => onSelect(a.id)} className="cursor-pointer absolute inset-0 rounded-xl" aria-label={accountTabLabel(a)} />
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <PlatformLogo platform={a.platform} size={14} />
                  <span className="truncate font-sans text-[13px] font-semibold text-ink">{accountTabLabel(a)}</span>
                </span>
                {net !== null && <DeltaBadge text={formatSigned(net, (v) => fmt(v)) ?? DASH} tone={toneOf(net)} />}
              </span>
              <span className={cn('font-sans text-[22px] font-semibold tabular-nums', count === null ? 'text-ink-faint' : 'text-ink')}>
                {fmt(count)}
              </span>
              {a.needsReconnect ? (
                <Link
                  href={`/workspace/${workspaceId}/connections` as never}
                  className="relative z-10 flex h-11 items-center justify-center gap-1.5 rounded-lg bg-band font-sans text-[12px] font-semibold text-[#C2410C] hover:bg-[#F3EEE4]"
                >
                  <Plug size={13} aria-hidden />
                  {t('reconnect')}
                </Link>
              ) : spark.some((v) => v !== null) ? (
                <Sparkline values={spark} labels={dayLabels} format={(v) => fmt(v)} />
              ) : (
                <span className="flex h-11 items-end font-sans text-[12px] text-ink-faint">{t('notMeasured')}</span>
              )}
            </div>
          )
        })}
      </div>

      {top.length > 0 && (
        <ChartCard title={t('topPosts')}>
          <ul className="flex w-full flex-col gap-3">
            {top.map((row, i) => (
              <li key={row.postId}>
                <button
                  type="button"
                  onClick={() => preview.open(row.postId, row.platform)}
                  disabled={preview.pendingId === row.postId}
                  className="cursor-pointer grid w-full grid-cols-[40px_minmax(0,280px)_minmax(0,1fr)_56px] items-center gap-4 rounded-lg text-left hover:bg-band"
                >
                  <PostThumb row={row} size={36} />
                  <span className="flex min-w-0 items-center gap-2">
                    <PlatformLogo platform={row.platform} size={13} />
                    <span className="truncate font-sans text-[13px] text-ink">{postTitle(row, t('untitled'))}</span>
                  </span>
                  <RankBar value={row.engagement} max={topMax} highlight={i === 0} className="h-[18px] rounded-[4px]" />
                  <span className="text-right font-sans text-[13px] font-semibold tabular-nums text-ink">{fmt(row.engagement)}</span>
                </button>
              </li>
            ))}
          </ul>
        </ChartCard>
      )}
      {preview.modal}
    </div>
  )
}
