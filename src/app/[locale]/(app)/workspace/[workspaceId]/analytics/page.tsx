'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Download, Share2 } from 'lucide-react'
import { PageShell } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { Anty } from '@/components/brand/anty'
import { FirstRunEmptyState, useFirstRunStep } from '@/components/onboarding/first-run-guide'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { AccountFilterPicker, type AccountFilter } from '@/components/workspace/analytics/account-filter'
import { RangePicker, rangeForDays, type DateRange } from '@/components/workspace/analytics/range-picker'
import { RaisedButton } from '@/components/ui/raised-button'
import { buildAnalyticsCsv, csvFilename } from '@/lib/metrics/analytics-csv'
import { KpiRow } from '@/components/workspace/analytics/kpi-row'
import { DailyImpressionsChart } from '@/components/workspace/analytics/daily-impressions-chart'
import { PlatformDonut } from '@/components/workspace/analytics/platform-donut'
import { TopPostsPanel } from '@/components/workspace/analytics/top-posts-panel'
import { SlotHeatmapPanel } from '@/components/workspace/analytics/slot-heatmap'
import {
  buildSlotHeatmap,
  kpiDeltas,
  rowsInSlot,
  summariseKpis,
  TIME_BANDS,
} from '@/lib/metrics/analytics-summary'
import type { WorkspacePerformance } from '@/lib/metrics/performance'
import type { EngagementChartDay, ImpressionsDay } from '@/lib/metrics/daily-impressions'
import { EngagementSeriesChart } from '@/components/workspace/analytics/engagement-series-chart'
import { FollowersPanel } from '@/components/workspace/analytics/followers-panel'
import type { FollowerAccountSeries } from '@/lib/metrics/follower-series'

/**
 * The route returns the lifetime performance rows plus the per-day engagement
 * series. The series is optional on the type because the route degrades to an
 * empty one rather than failing the page when its snapshot query cannot run.
 */
type AnalyticsResponse = WorkspacePerformance & {
  engagementDaily?: EngagementChartDay[]
  impressionsSeries?: ImpressionsDay[]
}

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
/** Index-aligned with `Date.getDay()`, so Sunday is 0. */
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

export default function AnalyticsPage() {
  const t = useTranslations('analytics')
  const firstRunStep = useFirstRunStep()
  const { currentWorkspace, loading } = useWorkspace()
  const { user } = useAuth()

  const [range, setRange] = React.useState<DateRange>(() => rangeForDays(90))
  const [filter, setFilter] = React.useState<AccountFilter>({})
  // Narrows the posts panel only, and stays client-side: the slot is a slice of
  // rows already fetched, so re-querying would be a round trip to learn nothing.
  const [slot, setSlot] = React.useState<{ weekday: number; bandKey: string } | null>(null)
  const [data, setData] = React.useState<AnalyticsResponse | null>(null)
  const [accountOptions, setAccountOptions] = React.useState<WorkspacePerformance['accounts']>([])
  const [state, setState] = React.useState<'idle' | 'loading' | 'error'>('idle')
  const [followers, setFollowers] = React.useState<FollowerAccountSeries[]>([])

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
        const json = (await res.json()) as AnalyticsResponse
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

  // Followers come from their own route: they exist before anything is
  // published, and a failure there costs this one panel, never the page.
  React.useEffect(() => {
    if (!workspaceId || !user) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/workspace/${workspaceId}/analytics/followers?${new URLSearchParams({
            from: range.from,
            to: range.to,
            ...(filter.accountId ? { accountId: filter.accountId } : {}),
            ...(filter.platform ? { platform: filter.platform } : {}),
          })}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok) throw new Error(`followers ${res.status}`)
        const json = (await res.json()) as { accounts?: FollowerAccountSeries[] }
        if (!cancelled) setFollowers(json.accounts ?? [])
      } catch {
        // error-reporting: log-only — the panel hides; the route reports its
        // own failures via serverErrorResponse
        if (!cancelled) setFollowers([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [workspaceId, user, range.from, range.to, filter.platform, filter.accountId])

  // Every panel is derived from one fetch, so a range or filter change has no
  // selection to invalidate — the handlers are plain setters again.
  // A slot selected against one cohort means nothing against another, so it is
  // dropped where the cohort changes rather than in an effect chasing it.
  const changeRange = (next: DateRange) => {
    setSlot(null)
    setRange(next)
  }
  const changeFilter = (next: AccountFilter) => {
    setSlot(null)
    setFilter(next)
  }

  // All three come from `data.rows` / `data.platforms`, the same source the
  // cards and the table read, so nothing on the page can contradict anything
  // else about the same window.
  const kpis = React.useMemo(
    () => (data ? summariseKpis(data.platforms) : null),
    [data],
  )
  const deltas = React.useMemo(
    () =>
      kpis
        ? kpiDeltas(kpis, data?.previous ? summariseKpis(data.previous) : null)
        : null,
    [kpis, data],
  )
  const heatmap = React.useMemo(
    () => (data ? buildSlotHeatmap(data.rows) : null),
    [data],
  )

  /**
   * The window as a CSV, built from the rows already on screen.
   *
   * No round trip: a second fetch could return a different cohort from the one
   * the reader is looking at, and an export that disagrees with the page is
   * worse than no export.
   */
  const exportCsv = () => {
    if (!data) return
    const blob = new Blob([buildAnalyticsCsv(data.rows)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = csvFilename(data.window)
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    setTimeout(() => {
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    }, 100)
  }

  // The NEWEST read in the window — when these numbers were last actually
  // refreshed, which is what the "Synced" label claims.
  //
  // Never the oldest. This badge once showed the stalest stamp: the cron only
  // queries posts inside its `maxAgeDays` window, so a post's `fetchedAt`
  // freezes permanently once it ages out, and the default range here is wider
  // than that window — so the badge pinned itself to a frozen post and never
  // moved. On prd it read 87 days stale while the cron had in fact refreshed at
  // 06:00 that morning.
  //
  // The stalest stamp was then shown separately as an "Oldest counter" badge,
  // removed 2026-09-02: it needed a tooltip to mean anything, and the fact it
  // was reaching for — that a post stops refreshing once it ages out — now
  // belongs on the post itself, where the reader is looking at the frozen
  // number. See `refreshCadence` in the post details modal.
  //
  // Note this is deliberately NOT "when did the cron last run". For a range
  // that is entirely in the past the cron runs on schedule and touches nothing
  // in view, so its run time would be a lie about these numbers; the newest
  // stamp in the window is the truth, and it equals the cron's last run
  // whenever the window holds a post the cron still refreshes.
  const syncedAt = React.useMemo(() => {
    const newest = (data?.platforms ?? []).map((p) => p.syncedAt).filter(Boolean) as string[]
    return newest.length ? newest.reduce((a, b) => (b > a ? b : a)) : null
  }, [data])

  if (loading || !currentWorkspace) {
    return <BrandedLoading variant="fullscreen" />
  }

  const platforms = data?.platforms ?? []
  const rows = data?.rows ?? []

  const slotRows = slot ? rowsInSlot(rows, slot) : rows
  const slotBand = slot ? TIME_BANDS.find((b) => b.key === slot.bandKey) : undefined
  const slotLabel =
    slot && slotBand
      ? t('topPosts.inSlot', {
          day: t(`heatmap.dayLong.${DAY_KEYS[slot.weekday]}`),
          from: slotBand.startHour,
          to: slotBand.endHour,
        })
      : undefined

  return (
    <PageShell bleed>
      {/* Topbar. The controls move up beside the title: they answer "whose
          posts, over what window", which is the first question the numbers
          below raise, and the old strip put them under a heading that then had
          nothing left to say. */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-4 border-b border-[#D8D3C9]">
        <div className="flex items-center gap-3">
          <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
            {t('title')}
          </h1>
          {syncedAt && (
            <span className="flex items-center gap-1.5 rounded-[3px] bg-band px-[9px] py-[5px]">
              <span className="h-1.5 w-1.5 rounded-full bg-flame" />
              <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-ink-muted">
                {t('syncedAt', { at: new Date(syncedAt).toLocaleString() })}
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <AccountFilterPicker accounts={accountOptions} value={filter} onChange={changeFilter} />
          <RangePicker range={range} onChange={changeRange} />
          <RaisedButton
            variant="primary"
            onClick={exportCsv}
            disabled={!data || rows.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            {t('export')}
          </RaisedButton>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-8 py-[22px] flex flex-col gap-[18px]">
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

      {data && platforms.length === 0 && state !== 'error' && firstRunStep && (
        <FirstRunEmptyState surface="analytics" step={firstRunStep} />
      )}

      {data && platforms.length === 0 && state !== 'error' && !firstRunStep && (
        <AppEmptyState
          icon={Share2}
          art={<Anty pose="carrying" height={120} />}
          title={t('empty.noPublished')}
          description={t('empty.noPublishedBody')}
        />
      )}

      {/* Followers do not wait for a first post. */}
      {data && platforms.length === 0 && state !== 'error' && <FollowersPanel accounts={followers} />}

      {platforms.length > 0 && kpis && deltas && heatmap && (
        <>
          <KpiRow totals={kpis} deltas={deltas} compareLabel={t('kpi.compare')} />

          {/* The two time charts share this row, half each. They are the only
              things in it: with the donut here too, three items competed for
              the width and the row overflowed the page. */}
          <div className="flex w-full flex-col gap-4 lg:flex-row">
            {/* Both are what was EARNED each day: engagement from the snapshot
                series, impressions from the platform where it has a daily
                figure (LinkedIn profiles) and the snapshot estimate elsewhere. */}
            <EngagementSeriesChart series={data?.engagementDaily ?? []} />
            <DailyImpressionsChart series={data?.impressionsSeries ?? []} />
          </div>

          <FollowersPanel accounts={followers} />

          {/* Top posts takes what is left after the two fixed-width panels,
              which is why it is the only flexible item in the row.

              `min-h` rather than `h`: the heatmap is a fixed grid — six bands of
              38px plus its header and weekday labels — and at 330px its labels
              rendered 17px BELOW the panel border, outside the box. Letting the
              row stretch to its tallest child sizes it correctly and keeps
              doing so if a band is ever added. Top posts still fills the height
              and scrolls its list internally. */}
          <div className="flex w-full flex-col gap-4 lg:min-h-[330px] lg:flex-row">
            <TopPostsPanel
              rows={slotRows}
              workspaceId={workspaceId ?? ''}
              filterLabel={slotLabel}
              onClearFilter={() => setSlot(null)}
            />
            <PlatformDonut
              platforms={platforms}
              selected={filter.platform}
              /* Reuses the account filter rather than adding a second notion of
                 "current platform" — the dropdown then shows what the donut did,
                 and there is one place to clear it. */
              onSelect={(platform) => changeFilter(platform ? { platform } : {})}
            />
            <SlotHeatmapPanel heatmap={heatmap} selected={slot} onSelect={setSlot} />
          </div>

        </>
      )}
      </div>
    </PageShell>
  )
}
