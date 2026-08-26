'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Share2 } from 'lucide-react'
import { PageShell, PageHeader, SectionHeading, segmentClass } from '@/components/ui/app-page'
import { AppEmptyState } from '@/components/ui/app-surface'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { PlatformMetricCard } from '@/components/workspace/analytics/platform-metric-card'
import { PostPerformanceTable } from '@/components/workspace/analytics/post-performance-table'
import type { WorkspacePerformance } from '@/lib/metrics/performance'

const RANGES = [7, 30, 90, 365] as const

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
 */
export default function AnalyticsPage() {
  const t = useTranslations('analytics')
  const { currentWorkspace, loading } = useWorkspace()
  const { user } = useAuth()

  const [days, setDays] = React.useState<number>(30)
  const [data, setData] = React.useState<WorkspacePerformance | null>(null)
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
          `/api/workspace/${workspaceId}/analytics/performance?days=${days}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok) throw new Error(`performance ${res.status}`)
        const json = (await res.json()) as WorkspacePerformance
        if (!cancelled) {
          setData(json)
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
  }, [workspaceId, user, days])

  if (loading || !currentWorkspace) {
    return <BrandedLoading variant="fullscreen" />
  }

  const platforms = data?.platforms ?? []
  const rows = data?.rows ?? []

  return (
    <PageShell>
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <div className="flex flex-wrap gap-1.5">
            {RANGES.map((r) => (
              <button key={r} className={segmentClass(days === r)} onClick={() => setDays(r)}>
                {t(`range.${r}`)}
              </button>
            ))}
          </div>
        }
      />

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
            <SectionHeading title={t('title')} description={t('subtitle')} />
            {/* Raised only in a grid of six or fewer, per the house surface
                rule; beyond that they become flat panels. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {platforms.map((summary) => (
                <PlatformMetricCard
                  key={summary.platform}
                  summary={summary}
                  raised={platforms.length <= 6}
                />
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-4">
            <SectionHeading title={t('table.title')} />
            <PostPerformanceTable rows={rows} platforms={platforms.map((p) => p.platform)} />
          </section>
        </>
      )}
    </PageShell>
  )
}
