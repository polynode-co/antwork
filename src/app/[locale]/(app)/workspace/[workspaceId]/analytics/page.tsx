'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronRight, Download, Share2 } from 'lucide-react'
import { PageShell } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { Anty } from '@/components/brand/anty'
import { FirstRunEmptyState, useFirstRunStep } from '@/components/onboarding/first-run-guide'
import { BrandedLoading } from '@/components/ui/branded-loading'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { billingHref, recommendedPlan } from '@/lib/billing/billing-link'
import { useSubscription } from '@/hooks/use-subscription'
import { useWorkspace } from '@/contexts/workspace-context'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { RangeSegments, rangeForDays, type DateRange } from '@/components/workspace/analytics/range-picker'
import { accountTabLabel } from '@/components/workspace/analytics/account-tabs'
import { StatusChip, useAccountKind } from '@/components/workspace/analytics/analytics-cards'
import { PlatformLogo } from '@/components/workspace/analytics/analytics-ui'
import { AnalyticsOverview } from '@/components/workspace/analytics/analytics-overview'
import { AccountAnalytics } from '@/components/workspace/analytics/account-analytics'
import { GrowthPanel } from '@/components/workspace/analytics/growth-panel'
import { buildAnalyticsCsv, csvFilename } from '@/lib/metrics/analytics-csv'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { accountStatus, outcomeTiles, rowsByAccount } from '@/lib/metrics/analytics-overview'
import type { PerformanceAccount, WorkspacePerformance } from '@/lib/metrics/performance'
import type { AccountSeries, WorkspaceSeries } from '@/lib/metrics/account-series'

/**
 * Workspace analytics, design C (2026-11-07): charts first, little text.
 *
 * Two views, the account in the URL (`?account=`) so a view survives a
 * reload and can be linked:
 *
 *   All accounts   four scorecards (followers, reach, engagement, saves and
 *                  shares), the selected one as a line against the window
 *                  before, followers and engagement by account, when posts
 *                  did best, each account as a card, and the top posts.
 *   One account    the same four outcomes for that account with a metric
 *                  switch, engagement per post by format, what each format
 *                  earns, timing, and every post with its numbers as bars.
 *
 * Two reads feed it, each failing alone:
 *
 *   /analytics/performance  posts published in the window with their
 *                           lifetime totals: post lists, formats, timing,
 *                           account statuses.
 *   /analytics/series       what each account EARNED per day, this window
 *                           and the one before: scorecards and charts.
 *
 * Honesty rules: a dash, never a zero, for anything not measured. Reach is
 * never added across different bases: the reach tile counts one basis and
 * names the networks it left out, under the chart.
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
  const firstRunStep = useFirstRunStep()
  const { currentWorkspace, loading } = useWorkspace()
  const { user } = useAuth()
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

  // An account id that is not one of this workspace's accounts reads as "All".
  const account = accountId ? tabAccounts.find((a) => a.id === accountId) ?? null : null

  const tiles = React.useMemo(
    () =>
      series.data
        ? outcomeTiles(series.data.accounts, { current: series.data.days.length, previous: series.data.previousDays.length })
        : [],
    [series.data],
  )
  const heatmap = React.useMemo(() => buildSlotHeatmap(rows), [rows])
  const accountRows = React.useMemo(() => (account ? (grouped.get(account.id) ?? []) : []), [account, grouped])
  const accountSeries = account ? seriesById.get(account.id) : undefined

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

  // Until BOTH first reads have answered, so sections do not jump as the
  // second lands. A failed read counts as answered. After the first answer,
  // a range change keeps the last numbers on screen.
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

  const switcher = tabAccounts.length > 0 && (
    <AccountSwitcher accounts={tabAccounts} selected={account} onSelect={selectAccount} allLabel={tv('tabs.all')} />
  )

  return (
    <PageShell className="max-w-none gap-6">
      {account ? (
        <header className="flex flex-col gap-4">
          <nav className="flex items-center gap-1.5 font-sans text-[13px]">
            <button type="button" onClick={() => selectAccount(null)} className="text-ink-soft hover:text-ink">
              {tv('title')}
            </button>
            <ChevronRight size={14} className="text-ink-faint" aria-hidden />
            <span className="font-medium text-ink">{accountTabLabel(account)}</span>
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-flame-tint">
                <PlatformLogo platform={account.platform} size={22} />
              </span>
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="truncate font-sans text-[24px] font-semibold text-ink">{accountTabLabel(account)}</h1>
                  <StatusChip
                    status={accountStatus(account, accountRows, accountSeries?.followers ?? null)}
                    platform={account.platform}
                    since={account.connectedAt}
                  />
                </div>
                <p className="font-sans text-[13px] text-ink-soft">
                  {tv('c.accountMeta', { kind: kind(account), count: accountRows.length })}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {switcher}
              <RangeSegments range={range} onChange={setRange} />
            </div>
          </div>
        </header>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-sans text-[26px] font-semibold text-ink">{tv('title')}</h1>
          <div className="flex flex-wrap items-center gap-2.5">
            {switcher}
            <RangeSegments range={range} onChange={setRange} />
            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => exportCsv('all')}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-sans text-[13px] font-medium text-ink-soft hover:bg-band hover:text-ink"
              >
                <Download size={14} aria-hidden />
                {tv('c.export')}
              </button>
            )}
          </div>
        </header>
      )}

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
            <p className="rounded-lg border border-rule bg-band px-4 py-3 font-sans text-[12.5px] text-ink-soft">
              {tv(perfFailed ? 'loadFailed.posts' : 'loadFailed.series')}
            </p>
          )}

          {account ? (
            <AccountAnalytics
              key={`${account.id}:${range.from}:${range.to}:${days.length}`}
              platform={account.platform}
              rows={accountRows}
              series={seriesFailed ? undefined : accountSeries}
              days={days}
              previousLength={series.data?.previousDays.length ?? days.length}
              workspaceId={workspaceId ?? ''}
              onExport={() => exportCsv('account')}
            />
          ) : null}
          {account && perf && series.data && <GrowthPanel rows={accountRows} series={seriesById} accounts={[account]} />}
          {!account && (
            <>
              {nothingYet && (
                <AppEmptyState
                  icon={Share2}
                  art={<Anty pose="carrying" height={120} />}
                  title={t('empty.noPublished')}
                  description={t('empty.noPublishedBody')}
                />
              )}
              <AnalyticsOverview
                key={`${range.from}:${range.to}`}
                tiles={tiles}
                accounts={tabAccounts}
                seriesById={seriesById}
                rows={rows}
                days={days}
                heatmap={heatmap}
                workspaceId={workspaceId ?? ''}
                onSelect={selectAccount}
              />
              {perf && series.data && (
                <GrowthPanel rows={rows} series={seriesById} accounts={tabAccounts} onSelect={selectAccount} />
              )}
            </>
          )}

          <p className="font-sans text-[12px] text-ink-faint">{tv('c.footnote', { days: span })}</p>
        </>
      )}
    </PageShell>
  )
}

/** "All accounts" or one account, as a dropdown. */
function AccountSwitcher({
  accounts,
  selected,
  onSelect,
  allLabel,
}: {
  accounts: PerformanceAccount[]
  selected: PerformanceAccount | null
  onSelect: (id: string | null) => void
  allLabel: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg border border-rule bg-white px-3 py-1.5 font-sans text-[13px] font-medium text-ink hover:border-[#D8D3C9]"
        >
          {selected && <PlatformLogo platform={selected.platform} size={14} />}
          <span className="max-w-[180px] truncate">{selected ? accountTabLabel(selected) : allLabel}</span>
          <ChevronDown size={14} className="text-ink-faint" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[14rem]">
        <DropdownMenuItem onSelect={() => onSelect(null)}>{allLabel}</DropdownMenuItem>
        {accounts.map((a) => (
          <DropdownMenuItem key={a.id} onSelect={() => onSelect(a.id)} className="gap-2">
            <PlatformLogo platform={a.platform} size={14} />
            <span className="truncate">{accountTabLabel(a)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
