'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { Anty } from '@/components/brand/anty'
import { FirstRunEmptyState, useFirstRunStep } from '@/components/onboarding/first-run-guide'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { billingHref, recommendedPlan } from '@/lib/billing/billing-link'
import { useSubscription } from '@/hooks/use-subscription'
import { useWorkspace } from '@/contexts/workspace-context'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { RangeSegments, rangeForDays, type DateRange } from '@/components/workspace/analytics/range-picker'
import { AccountTabs, accountTabLabel } from '@/components/workspace/analytics/account-tabs'
import { OutcomeTiles, useTileSource } from '@/components/workspace/analytics/outcome-tiles'
import { HistoryChart, type AccountMetric } from '@/components/workspace/analytics/account-history'
import { AccountBreakdown } from '@/components/workspace/analytics/account-breakdown'
import { AccountsTable, StatusChip, useAccountKind } from '@/components/workspace/analytics/accounts-table'
import { NetworkTrends } from '@/components/workspace/analytics/network-trends'
import { BestPosts } from '@/components/workspace/analytics/best-posts'
import { GrowthPanel } from '@/components/workspace/analytics/growth-panel'
import { TimingHeatmap } from '@/components/workspace/analytics/timing-heatmap'
import { NotMeasuredPanel } from '@/components/workspace/analytics/not-measured-panel'
import { AccountView } from '@/components/workspace/analytics/account-view'
import { formatChange, keyMetricBasis, useMetricLabel } from '@/components/workspace/analytics/analytics-ui'
import { buildAnalyticsCsv, csvFilename } from '@/lib/metrics/analytics-csv'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { granularityFor, sumSeries, type Granularity } from '@/lib/metrics/analytics-buckets'
import {
  accountStatus,
  bestFormatFinding,
  bestPosts,
  buildSummary,
  formatFinding,
  keyMetricSeries,
  notMeasured,
  outcomeTiles,
  rowsByAccount,
  SHOWN_TILES,
  type Summary,
  type TileKey,
} from '@/lib/metrics/analytics-overview'
import { keyMetricFor } from '@/lib/metrics/key-metric'
import type { WorkspacePerformance } from '@/lib/metrics/performance'
import type { AccountSeries, WorkspaceSeries } from '@/lib/metrics/account-series'

/**
 * Workspace analytics, v2.
 *
 * Two kinds of view behind one tab bar, the tab in the URL (`?account=`) so a
 * view survives a reload and can be linked:
 *
 *   All accounts   the outcomes a one-brand operator posts for (followers,
 *                  site visits, reach, saves and shares), what to do more
 *                  of, and every account judged by what matters on its own
 *                  network.
 *   One account    every metric that account's platform reports, each one's
 *                  history beside the previous window, and every post.
 *
 * Two reads feed it, each failing alone:
 *
 *   /analytics/performance  posts published in the window with their
 *                           lifetime totals. The post tables, best posts,
 *                           formats, timing and account statuses.
 *   /analytics/series       what each account EARNED per day, this window
 *                           and the one before. Tiles, growth, trends and
 *                           history charts.
 *
 * The honesty rules of the page this replaces still hold. A dash, never a
 * zero, for anything not measured. Reach-family numbers are never added
 * across different bases: the reach tile counts one basis and names the
 * networks it left out. Every sentence compares numbers shown on the page,
 * with a floor of posts before it says anything.
 */

/** A finished read, stamped with the request it answered. */
type Load<T> = { key: string; state: 'ready' | 'error'; data: T | null }

const ACCOUNT_PARAM = 'account'
/** Fired after this page pushes a new `?account=`, which `popstate` does not report. */
const ACCOUNT_EVENT = 'analytics:account'

function readAccountParam(): string | null {
  return new URLSearchParams(window.location.search).get(ACCOUNT_PARAM)
}

function subscribeToAccount(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange)
  window.addEventListener(ACCOUNT_EVENT, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(ACCOUNT_EVENT, onChange)
  }
}

function daysIn(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / 864e5) + 1
}

export default function AnalyticsPage() {
  const t = useTranslations('analytics')
  const tv = useTranslations('analytics.v2')
  const locale = useLocale()
  const firstRunStep = useFirstRunStep()
  const { currentWorkspace, loading } = useWorkspace()
  const { user } = useAuth()
  const label = useMetricLabel()
  const kind = useAccountKind()

  const [range, setRange] = React.useState<DateRange>(() => rangeForDays(30))
  const [performanceLoad, setPerformance] = React.useState<Load<WorkspacePerformance> | null>(null)
  const [seriesLoad, setSeries] = React.useState<Load<WorkspaceSeries> | null>(null)
  // The owner's plan has no analytics (Free on the plans); both routes say so
  // with a 402, and the page shows the upgrade instead of a load failure.
  const [locked, setLocked] = React.useState(false)
  const { subscription } = useSubscription()
  const tPlans = useTranslations('plans')

  const workspaceId = currentWorkspace?.id

  // The tab lives in the URL, so a view survives a reload and can be linked.
  // Not `useSearchParams`, as the posts page explains: the hook would make
  // this page need a Suspense boundary to prerender. The server snapshot is
  // "All accounts", so hydration matches and the tab appears right after.
  const accountId = React.useSyncExternalStore(subscribeToAccount, readAccountParam, () => null)

  const selectAccount = React.useCallback((next: string | null) => {
    const url = new URL(window.location.href)
    if (next) url.searchParams.set(ACCOUNT_PARAM, next)
    else url.searchParams.delete(ACCOUNT_PARAM)
    window.history.pushState({}, '', url.toString())
    window.dispatchEvent(new Event(ACCOUNT_EVENT))
    window.scrollTo({ top: 0 })
  }, [])

  // Each read is stamped with the window it asked for; one whose stamp is not
  // the current window is still loading, and its last answer stays on screen
  // meanwhile rather than flashing the page empty.
  const requestKey = `${workspaceId}:${range.from}:${range.to}`
  const loadingOf = <T,>(load: Load<T> | null) =>
    !load || load.key !== requestKey ? 'loading' : load.state
  // Another workspace's answer is never shown, not even while loading.
  const sameWorkspace = <T,>(load: Load<T> | null) =>
    load && load.key.startsWith(`${workspaceId}:`) ? load.data : null
  const performance = { state: loadingOf(performanceLoad), data: sameWorkspace(performanceLoad) }
  const series = { state: loadingOf(seriesLoad), data: sameWorkspace(seriesLoad) }

  // One authenticated GET, the same shape for both reads.
  const load = React.useCallback(
    async <T,>(path: string, params: Record<string, string>): Promise<T> => {
      if (!user || !workspaceId) throw new Error('not signed in')
      const token = await user.getIdToken()
      const res = await fetch(`/api/workspace/${workspaceId}/analytics/${path}?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.status === 402) setLocked(true)
      if (!res.ok) throw new Error(`${path} ${res.status}`)
      setLocked(false)
      return (await res.json()) as T
    },
    [user, workspaceId],
  )

  React.useEffect(() => {
    if (!workspaceId || !user) return
    let cancelled = false
    const key = `${workspaceId}:${range.from}:${range.to}`
    load<WorkspacePerformance>('performance', { from: range.from, to: range.to, compare: '1' })
      .then((data) => !cancelled && setPerformance({ key, state: 'ready', data }))
      .catch(() => {
        // error-reporting: log-only — the post sections hide and say so; the
        // route reports its own failures with frames via serverErrorResponse.
        if (!cancelled) setPerformance({ key, state: 'error', data: null })
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, user, range.from, range.to, load])

  React.useEffect(() => {
    if (!workspaceId || !user) return
    let cancelled = false
    const key = `${workspaceId}:${range.from}:${range.to}`
    load<WorkspaceSeries>('series', { from: range.from, to: range.to })
      .then((data) => !cancelled && setSeries({ key, state: 'ready', data }))
      .catch(() => {
        // error-reporting: log-only — the charts hide and say so; the route
        // reports its own failures with frames via serverErrorResponse.
        if (!cancelled) setSeries({ key, state: 'error', data: null })
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, user, range.from, range.to, load])

  const perf = performance.data
  const rows = React.useMemo(() => perf?.rows ?? [], [perf])
  const accounts = React.useMemo(() => perf?.accounts ?? [], [perf])
  const tabAccounts = React.useMemo(() => accounts.filter((a) => a.isActive), [accounts])
  const grouped = React.useMemo(() => rowsByAccount(rows), [rows])
  const seriesById = React.useMemo(
    () => new Map<string, AccountSeries>((series.data?.accounts ?? []).map((a) => [a.accountId, a])),
    [series.data],
  )
  const days = React.useMemo(() => series.data?.days ?? [], [series.data])
  const span = daysIn(range)

  // An account id that is not one of this workspace's tabs reads as "All".
  const account = accountId ? tabAccounts.find((a) => a.id === accountId) ?? null : null

  /* ---------------------------------------------------------------- All -- */

  const tiles = React.useMemo(
    () =>
      series.data
        ? outcomeTiles(series.data.accounts, { current: series.data.days.length, previous: series.data.previousDays.length })
        : null,
    [series.data],
  )
  // The big chart under the tiles draws the selected tile's history, all
  // accounts added up. It replaced "Audience growth", a stack of every
  // account's daily follower gains in its own colour that read as noise.
  const [tileKey, setTileKey] = React.useState<TileKey>(SHOWN_TILES[0])
  // Daily unless the reader picks weekly or monthly.
  const [chartGranularity, setChartGranularity] = React.useState<Granularity | null>(null)
  const [compare, setCompare] = React.useState(false)
  const tileSource = useTileSource()
  const tileMetric: AccountMetric | null = React.useMemo(() => {
    const tile = tiles?.find((x) => x.key === tileKey)
    if (!tile) return null
    const signed = tile.key === 'followers'
    return {
      // The chart only uses the key to format values; these read as plain counts.
      key: tile.key === 'followers' ? 'followers' : tile.key === 'engagement' ? 'engagement' : 'reach',
      label: tv(`tiles.${tile.key}.label`),
      value: tile.value,
      changeText: signed ? null : formatChange(tile.change),
      direction: tile.change,
      pair: tile.pair.current.some((v) => v !== null) || tile.pair.previous.some((v) => v !== null) ? tile.pair : undefined,
      source: tileSource(tile),
    }
  }, [tiles, tileKey, tv, tileSource])
  const publishedDays = React.useMemo(
    () => rows.map((r) => r.publishedAt?.slice(0, 10)).filter((d): d is string => Boolean(d)),
    [rows],
  )

  const heatmap = React.useMemo(() => buildSlotHeatmap(rows), [rows])
  const format = React.useMemo(() => bestFormatFinding(rows, tabAccounts), [rows, tabAccounts])
  const best = React.useMemo(() => bestPosts(rows, tabAccounts), [rows, tabAccounts])
  const gaps = React.useMemo(
    () => notMeasured(tabAccounts, rows, new Map(tabAccounts.map((a) => [a.id, seriesById.get(a.id)?.followers ?? null]))),
    [tabAccounts, rows, seriesById],
  )
  const tableAccounts = React.useMemo(
    () => accounts.filter((a) => a.isActive || (grouped.get(a.id)?.length ?? 0) > 0),
    [accounts, grouped],
  )

  /* ------------------------------------------------------------ Summary -- */

  const accountRows = React.useMemo(() => (account ? (grouped.get(account.id) ?? []) : []), [account, grouped])
  const accountSeries = account ? seriesById.get(account.id) : undefined

  const summary: Summary | null = React.useMemo(() => {
    if (!perf && !series.data) return null
    if (!account) {
      const tile = (key: string) => tiles?.find((x) => x.key === key)?.value ?? null
      return buildSummary({ followers: tile('followers'), visits: tile('visits'), format })
    }
    const metric = keyMetricFor(account.platform, accountRows)
    const pair = metric && accountSeries ? keyMetricSeries(accountSeries, metric) : undefined
    return buildSummary({
      followers: accountSeries ? sumSeries(accountSeries.followerGains.current) : null,
      visits: accountSeries?.metrics.linkClicks ? sumSeries(accountSeries.metrics.linkClicks.current) : null,
      format: metric ? formatFinding(accountRows, account.platform, metric) : null,
      trend: metric && pair ? { metric, current: sumSeries(pair.current), previous: sumSeries(pair.previous) } : undefined,
    })
  }, [perf, series.data, account, tiles, format, accountRows, accountSeries])

  const summaryText = (s: Summary | null): string | undefined => {
    if (!s) return undefined
    if (s.thin) return tv('summary.thin')
    const parts: string[] = []
    const direction = (s.followers ?? 0) >= 0 ? 'up' : 'down'
    if (account && s.followers !== null) {
      parts.push(tv('summary.accountFollowers', { direction, count: Math.abs(s.followers), days: span }))
      if (s.visits !== null) parts.push(tv('summary.visitsOnly', { visits: s.visits }))
    } else if (s.followers !== null && s.visits !== null) {
      parts.push(tv('summary.followersAndVisits', { direction, count: Math.abs(s.followers), visits: s.visits }))
    } else if (s.followers !== null) {
      parts.push(tv('summary.followersOnly', { direction, count: Math.abs(s.followers) }))
    } else if (s.visits !== null) {
      parts.push(tv('summary.visitsOnly', { visits: s.visits }))
    }
    if (s.highlight?.kind === 'format') {
      parts.push(
        tv('summary.format', {
          network: getPlatformDisplayName(s.highlight.platform),
          format: tv(`formatPlural.${s.highlight.format}`),
          multiple: s.highlight.multiple.toFixed(1),
          metric: label(s.highlight.metric, keyMetricBasis(s.highlight.platform, s.highlight.metric), true),
        }),
      )
    } else if (s.highlight?.kind === 'trend') {
      parts.push(
        tv('summary.trend', {
          metric: label(s.highlight.metric, account ? keyMetricBasis(account.platform, s.highlight.metric) : undefined),
          direction: s.highlight.change > 0 ? 'up' : 'down',
          pct: Math.round(Math.abs(s.highlight.change) * 100),
          days: span,
        }),
      )
    }
    return parts.join(' ')
  }

  /* --------------------------------------------------------------- CSV -- */

  const exportCsv = (scope: 'all' | 'account') => {
    if (!perf) return
    const list = scope === 'account' && account ? accountRows : rows
    const labelFor = (id: string) => {
      const a = accounts.find((x) => x.id === id)
      return a ? accountTabLabel(a) : undefined
    }
    const blob = new Blob([buildAnalyticsCsv(list, labelFor)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = csvFilename(perf.window, scope === 'account' && account ? accountTabLabel(account) : undefined)
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    setTimeout(() => {
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    }, 100)
  }

  if (loading || !currentWorkspace) {
    return <BrandedLoading variant="fullscreen" />
  }

  const windowLabel = (() => {
    if ([7, 14, 30, 90, 365].includes(span) && range.to === rangeForDays(span).to) return t('range.lastDays', { days: span })
    const fmt = (value: string) =>
      new Date(`${value}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
    return `${fmt(range.from)} – ${fmt(range.to)}`
  })()

  // Until BOTH first reads have answered. With either one enough, the faster
  // read (performance) drew "Do more of this" alone at the top for seconds,
  // then the series landed and the tiles and growth chart pushed it down.
  // A failed read counts as answered, so one failure never holds the page.
  // After the first answer, a range change keeps the last numbers on screen.
  const firstLoad = (performance.state === 'loading' && !perf) || (series.state === 'loading' && !series.data)
  const noAccounts = performance.state === 'ready' && accounts.length === 0
  const nothingYet =
    performance.state === 'ready' &&
    rows.length === 0 &&
    !(series.data?.accounts ?? []).some(
      (a) => Object.keys(a.metrics).length > 0 || a.followerGains.current.some((v) => v !== null),
    )
  const seriesFailed = series.state === 'error'
  const perfFailed = performance.state === 'error'
  const granularity = granularityFor(days.length)

  return (
    // More air between sections than the app default, so each reads as its own
    // block; full width like the other workspace pages, not PageShell's 1280px.
    <PageShell className="max-w-none gap-8 md:gap-10">
      <PageHeader
        look="landing"
        eyebrow={
          account
            ? `${t('title')} · ${kind(account)} · ${windowLabel}`
            : `${t('title')} · ${windowLabel} · ${tv('tabs.all')}`
        }
        title={account ? accountTabLabel(account) : tv('title')}
        description={summaryText(summary)}
        actions={<RangeSegments range={range} onChange={setRange} />}
      />

      {tabAccounts.length > 0 && <AccountTabs accounts={tabAccounts} selected={account?.id ?? null} onSelect={selectAccount} />}

      {firstLoad && !noAccounts && <BrandedLoading variant="inline" />}

      {locked && (
        <AppEmptyState
          icon={Share2}
          art={<Anty pose="carrying" height={120} />}
          title={tPlans('analyticsLocked.title')}
          description={tPlans('analyticsLocked.body')}
          action={
            <Link
              href={billingHref({
                plan: recommendedPlan(
                  'analytics',
                  (subscription?.plans?.accountsUsed ?? 0) + (subscription?.plans?.accountsPaused ?? 0),
                  subscription?.plans?.tier
                ),
                reason: 'analytics',
              })}
              className="bg-flame px-4 py-2.5 font-sans text-[13px] font-semibold text-ink hover:bg-[#FF8A4C]"
            >
              {tPlans('analyticsLocked.cta')}
            </Link>
          }
        />
      )}

      {perfFailed && seriesFailed && !locked && (
        <AppEmptyState icon={Share2} title={tv('loadFailed.title')} description={tv('loadFailed.body')} />
      )}

      {noAccounts && firstRunStep && <FirstRunEmptyState surface="analytics" step={firstRunStep} />}
      {noAccounts && !firstRunStep && (
        <AppEmptyState icon={Share2} title={t('empty.noAccounts')} description={t('empty.noAccountsBody')} />
      )}

      {!noAccounts && !firstLoad && !locked && !(perfFailed && seriesFailed) && (
        <>
          {(perfFailed || seriesFailed) && (
            <p className="border border-rule bg-band px-4 py-3 font-sans text-[12.5px] text-ink-soft">
              {tv(perfFailed ? 'loadFailed.posts' : 'loadFailed.series')}
            </p>
          )}

          {account ? (
            <>
              <div className="-mt-2 flex flex-wrap items-center gap-3">
                <StatusChip
                  status={accountStatus(account, accountRows, accountSeries?.followers ?? null)}
                  platform={account.platform}
                  since={account.connectedAt}
                />
              </div>
              <AccountView
                key={`${account.id}:${range.from}:${range.to}:${days.length}`}
                account={account}
                rows={accountRows}
                series={seriesFailed ? undefined : accountSeries}
                days={days}
                workspaceId={workspaceId ?? ''}
                onExport={() => exportCsv('account')}
              />
              {perf && series.data && <GrowthPanel rows={accountRows} series={seriesById} accounts={[account]} />}
            </>
          ) : (
            <>
              {nothingYet && (
                <AppEmptyState
                  icon={Share2}
                  art={<Anty pose="carrying" height={120} />}
                  title={t('empty.noPublished')}
                  description={t('empty.noPublishedBody')}
                />
              )}

              {tiles && (
                <OutcomeTiles tiles={tiles} days={span} dayKeys={days} selected={tileKey} onSelect={setTileKey} />
              )}

              <div className="flex w-full flex-col gap-5 lg:flex-row lg:items-stretch">
                {tileMetric && (
                  <div className="flex min-w-0 flex-1 flex-col">
                    <HistoryChart
                      className="flex-1"
                      metric={tileMetric}
                      days={days}
                      publishedDays={publishedDays}
                      granularity={chartGranularity ?? 'day'}
                      onGranularity={setChartGranularity}
                      compare={compare}
                      onCompare={setCompare}
                      below={(hovered) => {
                        const tile = tiles?.find((x) => x.key === tileKey)
                        return tile ? (
                          <AccountBreakdown
                            tileKey={tile.key}
                            parts={tile.parts}
                            accounts={accounts}
                            days={days}
                            hovered={hovered}
                            onSelect={selectAccount}
                          />
                        ) : null
                      }}
                    />
                  </div>
                )}
              </div>

              {/* "Do more of this" moved to Home, where the next post is decided. */}
              {perf && (
                <Link
                  href={`/workspace/${workspaceId}/home` as never}
                  className="-mt-4 flex items-center justify-between gap-3 border border-rule bg-band px-4 py-3 font-sans text-[13px] text-ink-soft transition-colors hover:bg-[#F3EEE4] md:-mt-6"
                >
                  <span>{tv('toHome.body')}</span>
                  <span className="shrink-0 font-semibold text-ink">{tv('toHome.cta')} →</span>
                </Link>
              )}

              {perf && (
                <AccountsTable
                  accounts={tableAccounts}
                  rows={grouped}
                  series={seriesById}
                  onSelect={selectAccount}
                  actions={
                    rows.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => exportCsv('all')}
                        className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-soft hover:text-ink"
                      >
                        {tv('accounts.export')}
                      </button>
                    ) : undefined
                  }
                />
              )}

              {series.data && days.length > 0 && (
                <NetworkTrends
                  accounts={tabAccounts}
                  series={seriesById}
                  rows={grouped}
                  days={days}
                  granularity={granularity}
                  onSelect={selectAccount}
                />
              )}

              {perf && <BestPosts posts={best} workspaceId={workspaceId ?? ''} />}

              {perf && series.data && (
                <GrowthPanel rows={rows} series={seriesById} accounts={tabAccounts} onSelect={selectAccount} />
              )}

              {perf && (
                <div className="flex w-full flex-col gap-5 lg:flex-row">
                  <TimingHeatmap
                    heatmap={heatmap}
                    title={tv('timing.title')}
                    note={tv('timing.sub')}
                    className="w-full"
                  />
                  <NotMeasuredPanel gaps={gaps} accounts={accounts} className="w-full lg:w-[400px] lg:shrink-0" />
                </div>
              )}
            </>
          )}
        </>
      )}
    </PageShell>
  )
}
