'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { granularityFor, percentChange, sumSeries, type Granularity } from '@/lib/metrics/analytics-buckets'
import { fieldBasis, formatAverages, supportedFields } from '@/lib/metrics/analytics-overview'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { keyMetricFor, type KeyMetric } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { AccountPostsTable } from './account-posts-table'
import { AllMetrics, HistoryChart, MetricStrip, useSourceLine, type AccountMetric } from './account-history'
import { AnalyticsPanel, formatChange, formatSigned, METRIC_LABEL, useCompact, useMetricLabel, useShortDate } from './analytics-ui'
import { TimingHeatmap } from './timing-heatmap'
import { useBestTimes } from '@/hooks/use-best-times'

/**
 * One account on its own: every metric its platform reports, each one's
 * history beside the previous window, what format and time work here, and
 * every post as a sortable table.
 */
export function AccountView({
  account,
  rows,
  series,
  days,
  workspaceId,
  onExport,
}: {
  account: PerformanceAccount
  rows: PerformanceRow[]
  series: AccountSeries | undefined
  days: string[]
  workspaceId: string
  onExport: () => void
}) {
  const t = useTranslations('analytics.v2')
  const tReason = useTranslations('analytics.followers.reason')
  const fmt = useCompact()
  const label = useMetricLabel()
  const shortDate = useShortDate()
  const source = useSourceLine()

  const keyMetric = keyMetricFor(account.platform, rows)
  const fields = React.useMemo(
    () => supportedFields(account.platform, rows, series, account.accountType),
    [account.platform, account.accountType, rows, series],
  )
  const basisOf = React.useCallback(
    (field: CumulativeMetricField): ReachBasis | undefined => fieldBasis(account.platform, field, series?.exact),
    [account.platform, series?.exact],
  )

  const metrics: AccountMetric[] = React.useMemo(() => {
    const followers = series?.followers ?? null
    const gains = series?.followerGains
    const net = gains && gains.current.some((v) => v !== null) ? sumSeries(gains.current) : null
    const followerMetric: AccountMetric = {
      key: 'followers',
      label: label('followers'),
      value: followers?.current ?? null,
      changeText: formatSigned(net, (v) => fmt(v)),
      direction: net,
      pair: gains && (gains.current.some((v) => v !== null) || gains.previous.some((v) => v !== null)) ? gains : undefined,
      reason:
        followers && followers.current === null
          ? tReason(followers.state === 'not_collected' ? 'not_collected' : (followers.reason ?? 'platform_error'))
          : undefined,
      source: source('followers', account.platform),
    }

    const fieldMetrics = fields.map((field): AccountMetric => {
      const pair = series?.metrics[field]
      const value = pair ? sumSeries(pair.current) : null
      const change = pair ? percentChange(value, sumSeries(pair.previous)) : null
      const awaiting = rows.some((r) => r.metrics[field]?.state === 'awaiting_permission')
      const exact = series?.exact?.field === field ? series.exact : null
      return {
        key: field,
        label: label(field, basisOf(field)),
        value,
        changeText: formatChange(change),
        direction: change,
        pair,
        // A counter the posts carry but no daily reading moved in this window
        // (a post past the refresh horizon) is in the posts table, not here.
        reason: pair
          ? undefined
          : t(
              awaiting
                ? 'reason.awaiting'
                : rows.some((r) => r.metrics[field]?.state === 'measured')
                  ? 'reason.noDaily'
                  : 'reason.notYet',
            ),
        source: exact
          ? source(exact.fromKey <= days[0] ? 'platform' : 'mixed', account.platform, shortDate(exact.fromKey))
          : source('estimated', account.platform),
      }
    })
    // Reach and what people did first, followers last, as on the overview tiles.
    return [...fieldMetrics, followerMetric]
  }, [series, fields, rows, account.platform, label, fmt, tReason, t, source, basisOf, shortDate, days])

  // The network's key metric, else the first one with a history; followers only when nothing else has one.
  const initialKey: AccountMetric['key'] =
    keyMetric && keyMetric !== 'engagement' && metrics.some((m) => m.key === keyMetric && m.pair)
      ? keyMetric
      : (metrics.find((m) => m.pair)?.key ?? 'followers')
  const [selectedKey, setSelectedKey] = React.useState<AccountMetric['key']>(initialKey)
  const [granularity, setGranularity] = React.useState<Granularity>(granularityFor(days.length))
  // The page keys this view by account and window, so a new account or range
  // starts from its own defaults rather than chasing them in an effect.

  const selected = metrics.find((m) => m.key === selectedKey) ?? metrics[0]
  const publishedDays = rows.map((r) => r.publishedAt?.slice(0, 10)).filter((d): d is string => Boolean(d))
  const heatmap = React.useMemo(() => buildSlotHeatmap(rows), [rows])
  const bestTimes = useBestTimes(workspaceId, account.id)
  const basis = Object.fromEntries(fields.map((f) => [f, basisOf(f)]).filter(([, b]) => b)) as Partial<
    Record<CumulativeMetricField, ReachBasis>
  >

  return (
    <div className="flex w-full flex-col gap-6">
      <MetricStrip metrics={metrics} selected={selected.key} onSelect={setSelectedKey} />
      <HistoryChart
        metric={selected}
        days={days}
        publishedDays={publishedDays}
        granularity={granularity}
        onGranularity={setGranularity}
      />
      <AllMetrics
        metrics={metrics.filter((m) => m.key !== selected.key)}
        days={days}
        granularity={granularity === 'day' && days.length > 14 ? 'week' : granularity}
        onSelect={(key) => {
          setSelectedKey(key)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />
      <div className="flex w-full flex-col gap-5 lg:flex-row lg:items-start">
        <FormatsPanel rows={rows} keyMetric={keyMetric} follows={fields.includes('follows')} />
        <TimingHeatmap
          heatmap={heatmap}
          best={bestTimes}
          title={t('timing.hereTitle')}
          note={t('timing.hereSub')}
          className="w-full lg:w-[520px] lg:shrink-0"
        />
      </div>
      <AccountPostsTable
        rows={rows}
        fields={fields}
        basis={basis}
        defaultSort={keyMetric}
        workspaceId={workspaceId}
        onExport={onExport}
      />
    </div>
  )
}

/**
 * Average per post, by format, for the metric this network is judged by and
 * for follows. A format with no measured post is left out rather than shown
 * at zero.
 */
function FormatsPanel({
  rows,
  keyMetric,
  follows,
}: {
  rows: PerformanceRow[]
  keyMetric: KeyMetric | null
  follows: boolean
}) {
  const t = useTranslations('analytics.v2.formats')
  const tFormat = useTranslations('analytics.v2.format')
  const fmt = useCompact()
  const label = useMetricLabel()

  const groups = [keyMetric, follows && keyMetric !== 'follows' ? ('follows' as const) : null]
    .filter((m): m is KeyMetric => Boolean(m))
    .map((metric) => ({ metric, averages: formatAverages(rows, metric) }))
    .filter((g) => g.averages.length > 0)

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')} className="w-full">
      {groups.length === 0 ? (
        <p className="px-5 py-8 font-sans text-[13px] leading-[1.5] text-ink-muted">{t('empty')}</p>
      ) : (
        <div className="flex flex-col gap-4 px-5 py-[18px]">
          {groups.map(({ metric, averages }) => {
            const top = averages[0].average || 1
            return (
              <div key={metric} className="flex flex-col gap-[7px]">
                <span className={METRIC_LABEL}>{label(metric)}</span>
                {averages.map((a, i) => (
                  <div key={a.format} className="grid grid-cols-[72px_minmax(0,1fr)_56px_56px] items-center gap-2.5">
                    <span className="font-sans text-[12.5px] text-ink">{tFormat(a.format)}</span>
                    <span className="h-2 bg-band">
                      <span
                        className={cn('block h-full', i === 0 ? 'bg-flame' : 'bg-[#E9E3D8]')}
                        style={{ width: `${Math.max((a.average / top) * 100, 2)}%` }}
                      />
                    </span>
                    <span className="text-right font-ibm-plex text-[14px] text-ink tabular-nums">{fmt(a.average, metric)}</span>
                    <span className="text-right font-mono text-[9.5px] text-ink-muted">{t('posts', { count: a.posts })}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}
    </AnalyticsPanel>
  )
}
