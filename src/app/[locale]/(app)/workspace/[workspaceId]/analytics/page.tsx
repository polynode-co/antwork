'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, Download, Share2 } from 'lucide-react'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { cn } from '@/lib/utils'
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
import { useAccountKind } from '@/components/workspace/analytics/analytics-cards'
import { PlatformLogo, useShortDate } from '@/components/workspace/analytics/analytics-ui'
import { AnalyticsOverview } from '@/components/workspace/analytics/analytics-overview'
import { AccountAnalytics } from '@/components/workspace/analytics/account-analytics'
import { FreshnessBar } from '@/components/workspace/analytics/freshness-bar'
import { reportClientFailure } from '@/lib/client-failure'
import { lastRead } from '@/lib/metrics/platform-analytics'
import { AccountPosts, useAccountPostRows } from '@/components/workspace/analytics/account-posts'
import { buildAnalyticsCsv, csvFilename } from '@/lib/metrics/analytics-csv'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { outcomeTiles, reportedPostIds, rowsByAccount, seriesFromResponse } from '@/lib/metrics/analytics-overview'
import { workspaceFindings } from '@/lib/metrics/do-more'
import type { PerformanceAccount, WorkspacePerformance } from '@/lib/metrics/performance'
import type { AccountSeries, WorkspaceSeries } from '@/lib/metrics/account-series'

/**
 * Workspace analytics, v3 (MgB71 / U3vK0I in antwork.pen, 2026-11-11): the
 * Home and Posts v3 language, thin rules and big light numbers.
 *
 * Account tabs (a dropdown on a phone), the account in the URL (`?account=`)
 * so a view survives a reload and can be linked:
 *
 *   All accounts   four outcomes in one panel (followers, reach, engagement,
 *                  saves and shares), the selected one charted per day
 *                  against the window before; "Do more of this"; every
 *                  account in one table with a total row; the top posts;
 *                  when posts did best.
 *   One account    the same panel for that account, engagement per post by
 *                  format, what each format earns, timing, and every post
 *                  with its numbers as bars.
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
 * never added across different bases: the reach tile and the table's total
 * row count one basis and name what they left out.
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
  const tv3 = useTranslations('analytics.v3')
  const shortDate = useShortDate()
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
  // Bumped after a Refresh so both reads run again; the numbers on screen stay
  // until the new ones land.
  const [reloads, setReloads] = React.useState(0)
  const [refreshing, setRefreshing] = React.useState(false)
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
  }, [workspaceId, user, range.from, range.to, load, reloads])

  React.useEffect(() => {
    if (!workspaceId || !user) return
    let cancelled = false
    const key = `${workspaceId}:${range.from}:${range.to}`
    load<Partial<WorkspaceSeries> | null>('series', { from: range.from, to: range.to })
      .then((body) => !cancelled && setSeries({ key, state: 'ready', data: seriesFromResponse(body) }))
      .catch(() => {
        // error-reporting: log-only — the charts hide and say so; the route
        // reports its own failures with frames via serverErrorResponse.
        if (!cancelled) setSeries({ key, state: 'error', data: null })
      })
    return () => {
      cancelled = true
    }
  }, [workspaceId, user, range.from, range.to, load, reloads])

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
  const findings = React.useMemo(() => (perf ? workspaceFindings(perf) : []), [perf])
  const accountRows = React.useMemo(() => (account ? (grouped.get(account.id) ?? []) : []), [account, grouped])

  // One account opens on its analytics; "Posts" lists the posts it published
  // in the window: the report's rows, so the list, its count and the CSV
  // agree. The choice belongs to the account it was made on, so another tab
  // starts over.
  const [viewFor, setViewFor] = React.useState<{ account: string; view: AccountView } | null>(null)
  const accountView: AccountView = account && viewFor?.account === account.id ? viewFor.view : 'analytics'
  const publishedIds = React.useMemo(
    () => (performance.state === 'ready' ? reportedPostIds(accountRows) : null),
    [performance.state, accountRows],
  )
  const { rows: accountPostRows, loading: accountPostsLoading } = useAccountPostRows(
    workspaceId ?? '',
    account?.id ?? '',
    publishedIds,
  )
  const accountSeries = account ? seriesById.get(account.id) : undefined
  // The window before, per network: this account's own only when it is the
  // workspace's one account on that network, or another account's posts
  // would be counted in its baseline.
  const accountPrevious = React.useMemo(() => {
    if (!account || !perf?.previous) return null
    if (accounts.filter((a) => a.platform === account.platform).length !== 1) return null
    return perf.previous.find((p) => p.platform === account.platform) ?? null
  }, [account, accounts, perf])

  /* ----------------------------------------------------------- Refresh -- */

  // The accounts the freshness line speaks for: the open tab, or all of them.
  const freshnessAccounts = React.useMemo(() => (account ? [account] : tabAccounts), [account, tabAccounts])
  // When any number on screen was last read from its network.
  const updatedAt = React.useMemo(() => lastRead(account ? accountRows : rows), [account, accountRows, rows])

  const refresh = async () => {
    if (!user || !workspaceId || refreshing) return
    setRefreshing(true)
    try {
      const token = await user.getIdToken()
      const params = new URLSearchParams({ from: range.from, to: range.to, ...(account ? { accountId: account.id } : {}) })
      const res = await fetch(`/api/workspace/${workspaceId}/analytics/refresh?${params}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`refresh ${res.status}`)
    } catch (error) {
      reportClientFailure(error, 'analytics.refresh')
    } finally {
      // Either way the page reads again: a refresh that failed halfway still
      // moved some numbers and started the accounts' rest.
      setReloads((n) => n + 1)
      setRefreshing(false)
    }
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

  const rangeText = tv3('range', { from: shortDate(range.from), to: shortDate(range.to), days: span })
  const subtitle = account
    ? [tv3('platform.common.on', { account: accountTabLabel(account), network: kind(account) }), rangeText].join(' · ')
    : [
        currentWorkspace.name,
        tv3('accounts', { count: tabAccounts.length }),
        rangeText,
      ].join(' · ')
  const exportButton = (className: string) =>
    rows.length > 0 && (
      <button type="button" onClick={() => exportCsv(account ? 'account' : 'all')} className={flatButtonClass('neutral', 'sm', className)}>
        <Download className="h-3.5 w-3.5" aria-hidden />
        {tv('c.export')}
      </button>
    )

  return (
    <PageShell className="max-w-[1240px] gap-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-ibm-plex text-[26px] font-light leading-[1.15] tracking-[-0.01em] text-ink md:text-[28px]">{t('title')}</h1>
            <p className="font-sans text-[13px] text-ink-soft md:text-[13.5px]">
              {subtitle}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
            <RangeSegments range={range} onChange={setRange} />
            {tabAccounts.length > 0 && (
              <div className="min-w-0 flex-1 md:hidden">
                <AccountSwitcher accounts={tabAccounts} selected={account} onSelect={selectAccount} allLabel={tv('tabs.all')} />
              </div>
            )}
            {exportButton('hidden md:inline-flex')}
          </div>
        </div>
        {tabAccounts.length > 0 && (
          <AccountTabs accounts={tabAccounts} selected={account} onSelect={selectAccount} allLabel={tv('tabs.all')} label={tv('tabs.label')} />
        )}
        {account && (
          <AccountViewTabs
            view={accountView}
            onChange={(view) => setViewFor({ account: account.id, view })}
            postCount={accountPostsLoading ? null : accountPostRows.length}
            labels={{ analytics: tv3('views.analytics'), posts: tv3('views.posts'), label: tv3('views.label') }}
          />
        )}
      </header>

      {!locked && perf && freshnessAccounts.length > 0 && (
        <FreshnessBar
          updatedAt={updatedAt}
          accounts={freshnessAccounts}
          refreshing={refreshing}
          onRefresh={refresh}
          connectionsHref={`/workspace/${workspaceId}/connections`}
        />
      )}

      {account && accountView === 'posts' && workspaceId && !locked && (
        perfFailed ? (
          <p className="rounded-[6px] border border-rule bg-band px-4 py-3 font-sans text-[12.5px] text-ink-soft">
            {tv('loadFailed.posts')}
          </p>
        ) : (
          <AccountPosts key={account.id} workspaceId={workspaceId} accountId={account.id} published={publishedIds} />
        )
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
                workspaceId,
              })}
              className={flatButtonClass('primary')}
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

      {accountView === 'analytics' && !noAccounts && !firstLoad && !locked && !(perfFailed && seriesFailed) && (
        <>
          {(perfFailed || seriesFailed) && (
            <p className="rounded-[6px] border border-rule bg-band px-4 py-3 font-sans text-[12.5px] text-ink-soft">
              {tv(perfFailed ? 'loadFailed.posts' : 'loadFailed.series')}
            </p>
          )}

          {account ? (
            <AccountAnalytics
              key={`${account.id}:${range.from}:${range.to}:${days.length}`}
              account={account}
              rows={accountRows}
              series={seriesFailed ? undefined : accountSeries}
              previous={accountPrevious}
              days={days}
              span={span}
              workspaceId={workspaceId ?? ''}
            />
          ) : null}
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
                findings={findings}
                workspaceId={workspaceId ?? ''}
                onSelect={selectAccount}
              />
            </>
          )}

          {!account && (
            <p className="border-t border-rule pt-4 font-sans text-[12px] text-ink-muted">{tv('c.footnote', { days: span })}</p>
          )}
          {exportButton('self-start md:hidden')}
        </>
      )}
    </PageShell>
  )
}

type AccountView = 'analytics' | 'posts'

/** One account's two views: its numbers, or the posts it published in the window. */
function AccountViewTabs({
  view,
  onChange,
  postCount,
  labels,
}: {
  view: AccountView
  onChange: (view: AccountView) => void
  /** Null while the posts load, so the number does not climb as they arrive. */
  postCount: number | null
  labels: { analytics: string; posts: string; label: string }
}) {
  const item = (active: boolean) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 font-sans text-[13px] transition-colors',
      active ? 'bg-ink text-white font-medium' : 'text-ink-soft hover:text-ink',
    )
  return (
    <div className="inline-flex w-max gap-1 rounded-[6px] border border-rule bg-white p-1" role="tablist" aria-label={labels.label}>
      <button type="button" role="tab" aria-selected={view === 'analytics'} onClick={() => onChange('analytics')} className={item(view === 'analytics')}>
        {labels.analytics}
      </button>
      <button type="button" role="tab" aria-selected={view === 'posts'} onClick={() => onChange('posts')} className={item(view === 'posts')}>
        {labels.posts}
        {postCount !== null && <span className={cn('font-mono text-[10.5px] tabular-nums', view === 'posts' ? 'text-white/70' : 'text-ink-muted')}>{postCount}</span>}
      </button>
    </div>
  )
}

/** "All accounts" or one account, as a dropdown: the tabs on a phone. */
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
        <button type="button" className={flatButtonClass('neutral', 'sm', 'w-full justify-between')}>
          <span className="flex min-w-0 items-center gap-2">
            {selected && <PlatformLogo platform={selected.platform} size={14} />}
            <span className="truncate">{selected ? accountTabLabel(selected) : allLabel}</span>
          </span>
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

/**
 * "All accounts" and each account as underlined tabs, as Posts v3 draws its
 * status tabs; a red dot marks an account that needs reconnecting. They
 * scroll sideways rather than wrap.
 */
function AccountTabs({
  accounts,
  selected,
  onSelect,
  allLabel,
  label,
}: {
  accounts: PerformanceAccount[]
  selected: PerformanceAccount | null
  onSelect: (id: string | null) => void
  allLabel: string
  label: string
}) {
  const tab = (active: boolean) =>
    cn(
      'flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 pb-2.5 pt-1 -mb-px font-sans text-[13.5px] transition-colors',
      active ? 'border-ink text-ink font-medium' : 'border-transparent text-ink-soft hover:text-ink',
    )
  return (
    <div className="hidden overflow-x-auto border-b border-rule [scrollbar-width:none] md:block [&::-webkit-scrollbar]:hidden">
      <div className="flex w-max gap-6" role="tablist" aria-label={label}>
        <button type="button" role="tab" aria-selected={!selected} onClick={() => onSelect(null)} className={tab(!selected)}>
          {allLabel}
          <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">{accounts.length}</span>
        </button>
        {accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={selected?.id === a.id}
            onClick={() => onSelect(a.id)}
            className={tab(selected?.id === a.id)}
          >
            <PlatformLogo platform={a.platform} size={14} />
            {accountTabLabel(a)}
            {a.needsReconnect && <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden />}
          </button>
        ))}
      </div>
    </div>
  )
}
