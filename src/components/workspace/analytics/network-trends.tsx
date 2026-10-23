'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import type { AccountSeries, SeriesPair } from '@/lib/metrics/account-series'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { bucketPair, percentChange, sumSeries, type Granularity } from '@/lib/metrics/analytics-buckets'
import { keyMetricSeries, reachFieldFor } from '@/lib/metrics/analytics-overview'
import { KEY_METRIC_RANKING, keyMetricFor, type KeyMetric } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { accountTabLabel } from './account-tabs'
import { useAccountKind } from './accounts-table'
import { AnalyticsPanel, ChangeText, DASH, formatChange, formatSigned, PlatformLogo, SparkBars, useBarTip, useCompact, useMetricLabel, METRIC_LABEL } from './analytics-ui'

interface TrendCell {
  label: string
  value: string
  change: number | null
  bars: (number | null)[]
  /** The hovered bar's line, one per bar. */
  tips: string[]
}

/**
 * One row per account, three small bar charts each: the reach family the
 * network reports, engagement, and followers. Bars
 * are what was earned per bucket; the newest is flame. A row opens the
 * account's own tab.
 */
export function NetworkTrends({
  accounts,
  series,
  rows,
  days,
  granularity,
  onSelect,
}: {
  accounts: PerformanceAccount[]
  series: Map<string, AccountSeries>
  rows: Map<string, PerformanceRow[]>
  days: string[]
  granularity: Granularity
  onSelect: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v2.trends')
  const fmt = useCompact()
  const label = useMetricLabel()
  const kind = useAccountKind()
  const barTip = useBarTip()

  const cellFor = (
    pair: SeriesPair | undefined,
    title: string,
    metric?: KeyMetric,
  ): TrendCell => {
    if (!pair) return { label: title, value: DASH, change: null, bars: [], tips: [] }
    const value = sumSeries(pair.current)
    const buckets = bucketPair(days, pair.current, pair.previous, granularity)
    return {
      label: title,
      value: fmt(value, metric),
      change: percentChange(value, sumSeries(pair.previous)),
      bars: buckets.map((b) => b.value),
      tips: buckets.map((b) => barTip(b, b.value === null ? null : fmt(b.value, metric))),
    }
  }

  const visible = accounts.filter((a) => a.isActive && series.has(a.id))
  if (visible.length === 0) return null

  return (
    <AnalyticsPanel title={t('title')} note={t('sub', { granularity: t(granularity) })}>
      {visible.map((account) => {
        const s = series.get(account.id) as AccountSeries
        const gains = s.followerGains
        const net = gains.current.some((v) => v !== null) ? sumSeries(gains.current) : null
        const current = s.followers?.current ?? null
        const start = current !== null && net !== null ? current - net : null
        const gainBuckets = bucketPair(days, gains.current, gains.previous, granularity)
        const followers: TrendCell = {
          label: t('followers'),
          value: fmt(current),
          change: net !== null && start !== null && start > 0 ? net / start : null,
          bars: gainBuckets.map((b) => b.value),
          // Bars are gains per bucket, so the line says "+3", not "3".
          tips: gainBuckets.map((b) => barTip(b, formatSigned(b.value, (v) => fmt(v)))),
        }
        const reach = reachFieldFor(s)
        const reachCell = cellFor(reach ? s.metrics[reach.field] : undefined, label('impressions', reach?.basis as ReachBasis | undefined))
        // Engagement on every row, the Engagement tile's measure, so the column
        // compares like with like. It used to be each network's own key metric,
        // which made Instagram and TikTok read "Shares" under a heading that
        // promised engagement (2026-10-23). A network with no engagement series
        // falls back to what it ranks by, never to the reach family.
        const candidates = [
          'engagement' as const,
          keyMetricFor(account.platform, rows.get(account.id) ?? []),
          ...(KEY_METRIC_RANKING[account.platform] ?? []),
        ].filter((m): m is KeyMetric => Boolean(m) && m !== 'impressions' && m !== 'reach')
        const metric = candidates.find((m) => keyMetricSeries(s, m)) ?? candidates[0]
        const keyCell = cellFor(keyMetricSeries(s, metric), label(metric), metric)
        const cells = [reachCell, keyCell, followers]

        return (
          <button
            key={account.id}
            type="button"
            onClick={() => onSelect(account.id)}
            className="flex w-full flex-col border-b border-rule text-left transition-colors last:border-b-0 hover:bg-band md:flex-row"
          >
            <span className="flex items-center gap-2 border-b border-rule p-4 md:w-[200px] md:shrink-0 md:border-b-0 md:border-r">
              <PlatformLogo platform={account.platform} size={16} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-sans text-[14px] font-semibold text-ink">{kind(account)}</span>
                <span className="truncate font-sans text-[12px] text-ink-muted">{accountTabLabel(account)}</span>
              </span>
            </span>
            <span className="grid flex-1 grid-cols-1 sm:grid-cols-3">
              {cells.map((c) => (
                <span
                  key={c.label}
                  className="flex min-w-0 flex-col gap-2 border-b border-rule px-[18px] py-3.5 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
                >
                  <span className="flex items-end justify-between gap-2">
                    <span className="flex flex-col gap-0.5">
                      <span className={METRIC_LABEL}>{c.label}</span>
                      <span className="font-ibm-plex text-[22px] font-light leading-none text-ink tabular-nums">{c.value}</span>
                    </span>
                    <ChangeText text={formatChange(c.change)} direction={c.change} />
                  </span>
                  {c.bars.length > 0 ? (
                    <SparkBars values={c.bars} tips={c.tips} height={38} />
                  ) : (
                    <span className="flex h-[38px] items-end font-sans text-[11px] text-ink-muted">{t('notMeasured')}</span>
                  )}
                </span>
              ))}
            </span>
          </button>
        )
      })}
    </AnalyticsPanel>
  )
}
