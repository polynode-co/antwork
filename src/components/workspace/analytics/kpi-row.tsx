'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import {
  formatRate,
  type ActionField,
  type Delta,
  type KpiDeltas,
  type KpiTotals,
} from '@/lib/metrics/analytics-summary'
import { ACTION_FIELDS } from '@/lib/metrics/metric-model'
import { formatDuration } from '@/lib/metrics/format-duration'

const DASH = '—'

function formatCount(value: number | null): string {
  if (value === null) return DASH
  return value.toLocaleString()
}

function formatDelta(delta: Delta): string {
  const sign = delta.value > 0 ? '+' : ''
  // `percent` is a RELATIVE CHANGE and genuinely is a 0-1 fraction — 0.124 is
  // "+12.4% more than last window". Not the same quantity as an engagement
  // rate, which is already a percentage and must not be scaled. See
  // `formatRate`.
  if (delta.kind === 'percent') return `${sign}${(delta.value * 100).toFixed(1)}%`
  if (delta.kind === 'points') return `${sign}${delta.value.toFixed(1)}pt`
  return `${sign}${delta.value}`
}

/**
 * A change, or nothing.
 *
 * Nothing, deliberately, when there is no comparable baseline — an empty space
 * says "we cannot tell you" where a `0%` would claim "it did not move".
 */
function DeltaBadge({ delta }: { delta: Delta | null }) {
  if (!delta || delta.value === 0) return null
  const up = delta.value > 0
  const Icon = up ? TrendingUp : TrendingDown

  return (
    <span
      className={cn(
        'flex shrink-0 items-center gap-1 pb-1 font-mono text-[11px] font-medium tabular-nums',
        up ? 'text-ok' : 'text-danger'
      )}
    >
      <Icon className="h-[11px] w-[11px]" aria-hidden />
      {formatDelta(delta)}
    </span>
  )
}

/** One ruled cell. The rules belong to the row, so the cell draws none. */
function KpiCard({
  label,
  value,
  delta,
  compare,
}: {
  label: string
  value: string
  delta: Delta | null
  compare: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 bg-paper p-4 sm:px-6 sm:py-5">
      <span className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#8C857D]">
        {label}
      </span>
      <div className="flex w-full flex-wrap items-end gap-x-3 gap-y-1">
        <span className="font-ibm-plex font-light text-[32px] leading-none sm:text-[44px] tracking-[-0.03em] text-ink tabular-nums">
          {value}
        </span>
        <DeltaBadge delta={delta} />
      </div>
      <span className="font-sans text-[11px] text-ink-muted">{compare}</span>
    </div>
  )
}

/**
 * The four headline numbers.
 *
 * "Views" is the workspace-wide sum of each platform's reach-family number
 * (LinkedIn and X impressions, Instagram views, Facebook reach). They are not
 * the same measurement, but one plain label reads better than a caveat under
 * every headline, so the page calls them all views.
 */
export function KpiRow({
  totals,
  deltas,
  compareLabel,
}: {
  totals: KpiTotals
  deltas: KpiDeltas
  compareLabel: string
}) {
  const t = useTranslations('analytics.kpi')

  return (
    // A 1px gap over a rule-coloured ground draws the rules between cells,
    // whichever way the grid wraps.
    <div className="grid w-full grid-cols-2 gap-px border border-rule bg-rule lg:grid-cols-4">
      <KpiCard
        label={t('impressions')}
        value={formatCount(totals.impressions)}
        delta={deltas.impressions}
        compare={compareLabel}
      />
      <KpiCard
        label={t('engagements')}
        value={formatCount(totals.engagements)}
        delta={deltas.engagements}
        compare={compareLabel}
      />
      <KpiCard
        label={t('rate')}
        value={formatRate(totals.rate)}
        delta={deltas.rate}
        compare={compareLabel}
      />
      <KpiCard
        label={t('posts')}
        value={totals.posts.toLocaleString()}
        delta={deltas.posts}
        compare={compareLabel}
      />
    </div>
  )
}

/**
 * The action counters: saves, link clicks, profile visits, follows, and the
 * time watched.
 *
 * These add across platforms, unlike the reach family, because a link click
 * is the same act everywhere. What does NOT hold everywhere is coverage, so
 * each card names the platforms it counted, and a card no platform in view can
 * report is not drawn at all rather than shown as a dash forever.
 */
export function ActionKpiRow({
  totals,
  deltas,
}: {
  totals: KpiTotals
  deltas: KpiDeltas
}) {
  const t = useTranslations('analytics.kpi')
  const fields = ACTION_FIELDS.filter((f) => totals.actions[f].reportable)
  // Watch time rides in the same row: it is counted the same way, and it is
  // the number a video-first account (YouTube, reels) actually lives by.
  const watch = totals.watchTime?.reportable ? totals.watchTime : null
  if (fields.length === 0 && !watch) return null

  const describe = ({ total, platforms }: { total: number | null; platforms: string[] }): string =>
    total === null
      ? t('notReportedYet')
      : t('fromPlatforms', { platforms: platforms.map(getPlatformDisplayName).join(', ') })
  const caption = (field: ActionField): string => describe(totals.actions[field])

  return (
    // Ruled like the headline row above it. Column count follows the cards
    // that are drawn, which is one to four depending on the platforms in view.
    <div className="grid w-full grid-cols-2 gap-px border border-rule bg-rule lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
      {fields.map((field) => (
        <KpiCard
          key={field}
          label={t(`actions.${field}`)}
          value={formatCount(totals.actions[field].total)}
          delta={deltas.actions[field]}
          compare={caption(field)}
        />
      ))}
      {watch && (
        <KpiCard
          label={t('watchTime')}
          value={watch.total === null ? DASH : formatDuration(watch.total)}
          delta={deltas.watchTime}
          compare={describe(watch)}
        />
      )}
    </div>
  )
}
