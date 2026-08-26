'use client'

import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { raisedCardClass } from '@/components/ui/raised-button'
import { panelClass, SURFACE } from '@/components/ui/app-surface'
import { getPlatformDisplayName, getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { measured, type MetricCell } from '@/lib/metrics/metric-model'
import type { PlatformSummary } from '@/lib/metrics/performance'
import { cohortDelta } from '@/lib/metrics/trend'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'
import { MetricTile } from './metric-tile'

/**
 * One card per platform. There is deliberately no workspace-wide card.
 *
 * Adding a LinkedIn impression to a TikTok view and a Facebook reach produces a
 * number with no unit, and until now that number was the headline figure AND
 * the denominator of the engagement rate. Post count is the only cross-platform
 * quantity that survives, because it is the only one that genuinely adds up.
 *
 * The reach tile is labelled by what the platform actually counts — Impressions
 * for LinkedIn, Views for TikTok, Reach for a Facebook page, and "30-day reach"
 * for Pinterest, whose number shrinks as a pin ages.
 *
 * When a previous cohort is supplied, each total carries its change against the
 * equally-long window before it. The post count carries one too, and that is
 * not decoration: reach and engagement are totals, so they fall when you simply
 * publish less. Without the volume delta beside them a quiet month reads as a
 * performance collapse. The engagement rate's change is given in percentage
 * POINTS — "+34%" on a figure that is itself a percentage means two different
 * things and the reader cannot tell which.
 */
export function PlatformMetricCard({
  summary,
  previous,
  raised,
}: {
  summary: PlatformSummary
  /** Same platform over the preceding window. Absent = no comparison shown. */
  previous?: PlatformSummary
  /** Raised only in a grid of six or fewer, per the house surface rule. */
  raised: boolean
}) {
  const t = useTranslations('analytics')
  // See MetricTile: `undefined` here is a hydration mismatch waiting for the
  // first render that is not gated behind a client fetch.
  const locale = useLocale()
  const isUnattributed = summary.platform === UNATTRIBUTED

  const cell = (value: number | null | undefined): MetricCell =>
    value == null ? { value: null, state: 'never_fetched' } : measured(value)

  const counts = { current: summary.postCount, previous: previous?.postCount ?? 0 }
  const delta = (a: number | null | undefined, b: number | null | undefined) =>
    previous ? cohortDelta(a, b, counts) : null

  const reachDelta = delta(summary.totals.impressions, previous?.totals.impressions)
  const engagementDelta = delta(summary.engagement, previous?.engagement)
  // Volume is a count, not a measurement, so it compares directly — but it is
  // still suppressed under three posts a side, for the same reason.
  const postDelta = cohortDelta(summary.postCount, previous?.postCount, counts)
  const ratePoints =
    previous && summary.rate !== null && previous.rate !== null && counts.previous >= 3 && counts.current >= 3
      ? Math.round((summary.rate - previous.rate) * 10) / 10
      : null

  const logo = isUnattributed ? null : getPlatformLogo(summary.platform)

  const reachLabel = summary.reachBasis
    ? t(`metric.${summary.reachBasis === 'reach_30d' ? 'reach30d' : summary.reachBasis}`)
    : t('metric.impressions')

  return (
    <div className={cn(raised ? raisedCardClass() : panelClass(), 'bg-paper')}>
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-rule bg-band">
        {!isUnattributed && logo && (
          <Image
            src={logo}
            alt=""
            width={16}
            height={16}
            className={cn('shrink-0', platformLogoNeedsInvert(summary.platform) && 'invert')}
          />
        )}
        <span className="font-sans text-[13px] font-semibold text-ink">
          {isUnattributed ? t('table.unattributed') : getPlatformDisplayName(summary.platform)}
        </span>
        <span className="ml-auto font-sans text-[12px] text-ink-muted tabular-nums">
          {t('metric.postsCount', { count: summary.postCount })}
          {postDelta != null && (
            <span
              className="ml-1.5"
              style={{ color: postDelta >= 0 ? SURFACE.ok : SURFACE.danger }}
              title={t('trend.vsPreviousTitle')}
            >
              {postDelta > 0 ? '+' : ''}
              {postDelta}%
            </span>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4">
        <MetricTile
          label={reachLabel}
          cell={cell(summary.totals.impressions)}
          delta={reachDelta}
          divider
          emphasis
        />
        <MetricTile
          label={t('metric.engagement')}
          cell={cell(summary.engagement)}
          delta={engagementDelta}
          divider
          emphasis
        />
        <MetricTile label={t('metric.likes')} cell={cell(summary.totals.likes)} divider />
        <MetricTile label={t('metric.comments')} cell={cell(summary.totals.comments)} />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 border-t border-rule">
        {/* Only where the denominator means something — Pinterest gets none,
            because its 30-day window shrinks while engagement only grows, so
            the rate would climb with no change in performance. */}
        {summary.rate !== null && (
          <span className="font-sans text-[11px] text-ink-muted tabular-nums">
            {t('metric.engagementRate')}: <span className="text-ink font-medium">{summary.rate}%</span>
            {ratePoints !== null && ratePoints !== 0 && (
              <span
                className="ml-1.5"
                style={{ color: ratePoints > 0 ? SURFACE.ok : SURFACE.danger }}
                title={t('trend.vsPreviousTitle')}
              >
                {t('trend.points', { value: `${ratePoints > 0 ? '+' : ''}${ratePoints}` })}
              </span>
            )}
          </span>
        )}
        {summary.asOf && (
          <span className="font-sans text-[11px] text-ink-faint">
            {t('asOf', { date: new Date(summary.asOf).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })}
          </span>
        )}
        {summary.skipped > 0 && (
          <span className="font-sans text-[11px] text-ink-faint">
            {t('unavailable.skipped', { count: summary.skipped })}
          </span>
        )}
      </div>
    </div>
  )
}
