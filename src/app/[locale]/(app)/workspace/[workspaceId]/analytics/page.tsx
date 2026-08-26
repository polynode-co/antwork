'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { PageShell, PageHeader, SectionHeading } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { PlatformMetricCard } from '@/components/workspace/analytics/platform-metric-card'
import { PerformanceTrend } from '@/components/workspace/analytics/performance-trend'
import { PostPerformanceTable } from '@/components/workspace/analytics/post-performance-table'
import { AccountFilterPicker, type AccountFilter } from '@/components/workspace/analytics/account-filter'
import { RangePicker, rangeForDays, type DateRange } from '@/components/workspace/analytics/range-picker'
import { autoGranularity, buildTrends, type Granularity, type TrendBucket } from '@/lib/metrics/trend'
import type { WorkspacePerformance } from '@/lib/metrics/performance'

/**
 * Workspace analytics.
 *
 * Rebuilt around one question the old page could not answer: what does this
 * number mean? It reported a single "Total Impressions" that summed LinkedIn
 * impressions, TikTok views, Facebook reach and a Pinterest 30-day window, then
 * divided engagement by it — and plotted a 7-day rolling AVERAGE of single-digit
 * daily deltas, which is where the 0.6 on the y-axis came from.
 *
 * Three things changed:
 *
 *   Per platform, never summed. There is no workspace-wide figure except the
 *   post count, because it is the only quantity that genuinely adds up.
 *
 *   Posts, not days. A workspace can have few published posts;
 *   a daily series over that is mostly
 *   structural zeros, and smoothing it destroys the metric rather than
 *   clarifying it.
 *
 *   A dash, never a zero, for anything a platform cannot report. Every number
 *   on screen goes through MetricTile, which only accepts a MetricCell.
 *
 * What one window cannot answer is "am I improving", so two things sit either
 * side of the cards: each total carries its change against the preceding window
 * of equal length, and — once there are enough months to read a direction from
 * — a trend section buckets the same rows by calendar month. Both are derived
 * from the rows the table lists, so the chart cannot contradict the number
 * above it.
 */
export default function AnalyticsPage() {
  const t = useTranslations('analytics')
  const { currentWorkspace, loading } = useWorkspace()
  const { user } = useAuth()

  const [range, setRange] = React.useState<DateRange>(() => rangeForDays(90))
  const [filter, setFilter] = React.useState<AccountFilter>({})
  const [granularity, setGranularity] = React.useState<Granularity | null>(null)
  // Which trend bucket the posts table is narrowed to, if the reader clicked a
  // bar. Held here rather than in the chart because the table is its sibling.
  const [focus, setFocus] = React.useState<{ platform: string; bucket: TrendBucket } | null>(null)
  const [data, setData] = React.useState<WorkspacePerformance | null>(null)
  const [accountOptions, setAccountOptions] = React.useState<WorkspacePerformance['accounts']>([])
  const [state, setState] = React.useState<'idle' | 'loading' | 'error'>('idle')

  const workspaceId = currentWorkspace?.id

  React.useEffect(() => {
    if (!workspaceId || !user) return
    let cancelled = false

    ;(async () => {
      setState('loading')
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/workspace/${workspaceId}/analytics/performance?${new URLSearchParams({
            from: range.from,
            to: range.to,
            compare: '1',
            ...(filter.accountId ? { accountId: filter.accountId } : {}),
            ...(filter.platform ? { platform: filter.platform } : {}),
          })}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok) throw new Error(`performance ${res.status}`)
        const json = (await res.json()) as WorkspacePerformance
        if (!cancelled) {
          setData(json)
          // Narrowing to one account narrows nothing about which accounts
          // EXIST, so the filter keeps the full list it was last given.
          if (!filter.platform && !filter.accountId) setAccountOptions(json.accounts)
          setState('idle')
        }
      } catch {
        // error-reporting: log-only — the fetch either succeeded or the user
        // sees the error state below. The route already reports its own
        // failures with frames via serverErrorResponse.
        if (!cancelled) setState('error')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [workspaceId, user, range.from, range.to, filter.platform, filter.accountId])

  // Derived here rather than server-side on purpose: the trend must come from
  // the same rows the cards summarise and the table lists. A second source is
  // how the old page ended up with three clocks disagreeing on one screen, and
  // when the row cap truncates the window this way it truncates all three
  // equally instead of leaving the chart claiming more than the table shows.
  const effectiveGranularity = granularity ?? autoGranularity(range.from, range.to)

  // A bar selected on one range means nothing on another, so the selection is
  // dropped where the change happens rather than in an effect reacting to it.
  const changeRange = (next: DateRange) => {
    setFocus(null)
    setRange(next)
  }
  const changeGranularity = (next: Granularity) => {
    setFocus(null)
    setGranularity(next)
  }
  const changeFilter = (next: AccountFilter) => {
    setFocus(null)
    setFilter(next)
  }

  const trends = React.useMemo(
    () =>
      data ? buildTrends(data.rows, data.platforms, data.window, effectiveGranularity) : [],
    [data, effectiveGranularity],
  )

  if (loading || !currentWorkspace) {
    return <BrandedLoading variant="fullscreen" />
  }

  const platforms = data?.platforms ?? []
  const rows = data?.rows ?? []

  // Clicking a bar narrows the table to that bucket, on that platform. Half-open
  // on `end` so a post published at the boundary lands in exactly one bucket.
  const visibleRows = focus
    ? rows.filter(
        (r) =>
          r.platform === focus.platform &&
          r.publishedAt !== null &&
          r.publishedAt >= focus.bucket.start &&
          r.publishedAt < focus.bucket.end,
      )
    : rows

  return (
    <PageShell>
      {/* The rule under the title is dropped: the toolbar below carries its own
          border, and two horizontal lines 24px apart is a seam, not a header. */}
      <PageHeader title={t('title')} description={t('subtitle')} className="pb-0 border-b-0" />

      {/*
        One control strip instead of three clusters stacked in the header's
        action slot, which is sized for a button and left them right-aligned at
        three different widths with no shared edge.
        Reads left to right as the question it answers: whose posts, over what
        window, grouped how.
      */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3 px-3 py-2.5 bg-band border border-rule">
        {/* Held across refetches: the account list comes back with every
            response, and dropping to `[]` while one is in flight would make the
            control vanish and reappear on each change. */}
        <AccountFilterPicker accounts={accountOptions} value={filter} onChange={changeFilter} />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 lg:ml-auto">
          <RangePicker
            range={range}
            onChange={changeRange}
            granularity={effectiveGranularity}
            onGranularityChange={changeGranularity}
          />
        </div>
      </div>

      {state === 'loading' && !data && <BrandedLoading variant="inline" />}

      {/* A failed fetch used to render as a page full of zeros, indistinguishable
          from a genuinely empty workspace. */}
      {state === 'error' && (
        <AppEmptyState
          icon={Share2}
          title={t('empty.noAccounts')}
          description={t('empty.noAccountsBody')}
        />
      )}

      {data && platforms.length === 0 && state !== 'error' && (
        <AppEmptyState
          icon={Share2}
          title={t('empty.noPublished')}
          description={t('empty.noPublishedBody')}
        />
      )}

      {platforms.length > 0 && (
        <>
          <section className="flex flex-col gap-4">
            <SectionHeading title={t('byPlatform.title')} description={t('byPlatform.description')} />
            {/* Raised only in a grid of six or fewer, per the house surface
                rule; beyond that they become flat panels. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {platforms.map((summary) => (
                <PlatformMetricCard
                  key={summary.platform}
                  summary={summary}
                  previous={data?.previous?.find((p) => p.platform === summary.platform)}
                  raised={platforms.length <= 6}
                />
              ))}
            </div>
          </section>

          {/* One panel for the whole workspace, not one per platform: the chip
              row inside it carries every platform's headline, and the chart
              shows whichever is selected. Hidden below three populated months —
              two points is a comparison, which the deltas on the cards already
              give, and calling it a trend would be the same overreach as the
              chart this replaced. */}
          {trends.length > 0 && (
            <section className="flex flex-col gap-4">
              <SectionHeading title={t('trend.title')} description={t('trend.description')} />
              <PerformanceTrend
                trends={trends}
                focus={focus ? { platform: focus.platform, bucketKey: focus.bucket.key } : null}
                onSelectBucket={(platform, bucket) =>
                  setFocus(bucket ? { platform, bucket } : null)
                }
              />
            </section>
          )}

          <section className="flex flex-col gap-4">
            <SectionHeading
              title={t('table.title')}
              description={focus ? t('trend.filteredTo') : undefined}
            />
            <PostPerformanceTable
              rows={visibleRows}
              platforms={platforms.map((p) => p.platform)}
              /* The header filter already narrows by platform AND account, so
                 a second platform control below would be a way to reach a state
                 the one above says you are not in. */
              showPlatformFilter={false}
            />
          </section>
        </>
      )}
    </PageShell>
  )
}
