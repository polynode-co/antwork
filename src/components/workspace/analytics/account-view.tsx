'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { percentChange, sumSeries, type Granularity } from '@/lib/metrics/analytics-buckets'
import { fieldBasis, supportedFields } from '@/lib/metrics/analytics-overview'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { keyMetricFor } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { AccountPostsTable } from './account-posts-table'
import { AllMetrics, HistoryChart, MetricStrip, useSourceLine, type AccountMetric } from './account-history'
import { formatChange, formatSigned, useCompact, useMetricLabel, useShortDate } from './analytics-ui'
import { TimingHeatmap } from './timing-heatmap'
import { FormatsPanel } from './formats-panel'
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
  // Daily by default, whatever the window; weekly and monthly are a click away.
  const [granularity, setGranularity] = React.useState<Granularity>('day')
  // Off by default: this window alone reads as a trend; the previous one is on request.
  const [compare, setCompare] = React.useState(false)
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
        compare={compare}
        onCompare={setCompare}
      />
      <AllMetrics
        metrics={metrics.filter((m) => m.key !== selected.key)}
        days={days}
        // The same grain as the big chart, so daily means daily everywhere on the page.
        granularity={granularity}
        compare={compare}
        onSelect={(key) => {
          setSelectedKey(key)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
      />
      {/* One row, both panels the same height, so neither leaves blank space
          under it: when to post, and the formats donut beside it. */}
      <div className="flex w-full flex-col gap-5 lg:flex-row lg:items-stretch">
        <TimingHeatmap
          heatmap={heatmap}
          best={bestTimes}
          title={t('timing.hereTitle')}
          note={t('timing.hereSub')}
          className="min-w-0 flex-1"
        />
        <FormatsPanel
          rows={rows}
          keyMetric={keyMetric}
          follows={fields.includes('follows')}
          className="w-full lg:w-[380px] lg:shrink-0"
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

