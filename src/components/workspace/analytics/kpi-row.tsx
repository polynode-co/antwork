'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatRate, type Delta, type KpiDeltas, type KpiTotals } from '@/lib/metrics/analytics-summary'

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
 * A change badge, or nothing.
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
        'flex shrink-0 items-center gap-1 rounded-[3px] px-[7px] py-[3px]',
        up ? 'bg-flame-tint' : 'bg-band'
      )}
    >
      <Icon className={cn('h-[11px] w-[11px]', up ? 'text-flame' : 'text-[#B3261E]')} />
      <span
        className={cn(
          'font-mono text-[10px] font-semibold tabular-nums',
          up ? 'text-ink' : 'text-[#B3261E]'
        )}
      >
        {formatDelta(delta)}
      </span>
    </span>
  )
}

function KpiCard({
  label,
  value,
  delta,
  compare,
  note,
}: {
  label: string
  value: string
  delta: Delta | null
  compare: string
  note?: string
}) {
  return (
    <div className="flex flex-1 min-w-0 flex-col gap-[9px] rounded-[4px] border-[1.5px] border-ink bg-paper p-3.5 sm:p-[17px] shadow-[0_3px_0_0_theme(colors.lift)]">
      <span className="font-mono text-[9px] font-semibold tracking-[0.133em] text-[#8C857D]">
        {label}
      </span>
      <div className="flex w-full flex-wrap items-end gap-2.5">
        <span className="font-sans text-[24px] leading-[24px] sm:text-[30px] sm:leading-[30px] font-bold tracking-[-0.02em] text-ink tabular-nums">
          {value}
        </span>
        <DeltaBadge delta={delta} />
      </div>
      <span className="font-sans text-[11px] text-ink-muted">{compare}</span>
      {note && (
        <span className="font-sans text-[11px] leading-[1.45] text-[#B3261E]">{note}</span>
      )}
    </div>
  )
}

/**
 * The four headline numbers.
 *
 * Impressions and the rate derived from them are workspace-wide SUMS across
 * platforms, and `ReachBasis` spans impressions, views, reach and a 30-day
 * window — so on a multi-platform workspace that total is adding quantities
 * that do not mean the same thing. It is shown regardless, because a headline
 * is what this row is for, with the mixed basis named underneath rather than
 * left for the reader to discover. Engagements and posts sum cleanly and carry
 * no such note.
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

  const mixed = totals.bases.length > 1
  const mixedNote = mixed
    ? t('mixedBasis', { bases: totals.bases.map((b) => t(`basis.${b}`)).join(', ') })
    : undefined

  return (
    <div className="grid w-full grid-cols-2 gap-3 sm:gap-4 lg:flex lg:flex-row">
      <KpiCard
        label={t('impressions')}
        value={formatCount(totals.impressions)}
        delta={deltas.impressions}
        compare={compareLabel}
        note={mixedNote}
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
        note={mixedNote}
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
