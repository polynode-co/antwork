'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Sparkle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SHOWN_TILES, type OutcomeTile, type TileKey } from '@/lib/metrics/analytics-overview'
import { BOX } from './analytics-cards'
import { CompareToggle, INK, PairedBars, PREVIOUS_FILL, Sparkline, useComparePrevious } from './charts'
import { formatChange, formatSigned, useCompact, useMetricLabel, useShortDate } from './analytics-ui'

/**
 * The four outcomes (followers, reach, engagement, saves and shares) in one
 * panel, for all accounts or for one (Analytics v3, MgB71): each a number in
 * Home's glance style with its change, a sparkline and what it was before;
 * the selected one charted per day underneath, this window against the one
 * before as paired bars.
 *
 * Followers spark as a running total (the count when one exists) and chart as
 * followers gained per day. The other three spark and chart per day.
 */

type Values = (number | null)[]

/** Running total; leading unmeasured days stay null, later gaps carry the last total. */
function runningTotal(gains: readonly (number | null)[], start: number): Values {
  let total: number | null = null
  return gains.map((g) => {
    if (g === null) return total
    total = (total ?? start) + g
    return total
  })
}

/** The tile's name: "Reach" across accounts, the network's own word ("Views") on one. */
function useTileLabel(own: boolean) {
  const t = useTranslations('analytics.v2.tiles')
  const label = useMetricLabel()
  return (tile: OutcomeTile) => (own && tile.key === 'reach' && tile.basis ? label('impressions', tile.basis) : t(`${tile.key}.label`))
}

/** "+2.1%" below ten percent, "+42%" above: the change a glance number carries. */
function changeText(change: number | null): string | null {
  if (change === null || !Number.isFinite(change)) return null
  if (Math.abs(change) >= 0.1) return formatChange(change)
  const pct = Math.round(change * 1000) / 10
  if (pct === 0) return '0%'
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`
}

interface Glance {
  key: TileKey
  label: string
  value: string
  change: { text: string; up: boolean } | null
  spark: Values
  caption: string
}

export function MetricsPanel({
  tiles,
  followersNow,
  days,
  own,
  notes,
}: {
  tiles: OutcomeTile[]
  /** The latest follower count across the accounts, when any account reports one. */
  followersNow: number | null
  days: string[]
  /** One account: the reach tile takes that network's own word. */
  own: boolean
  /** What each tile counts or leaves out, after its "before" figure in the caption. */
  notes?: Partial<Record<TileKey, string | null>>
}) {
  const t = useTranslations('analytics.v3')
  const tc = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const tileLabel = useTileLabel(own)
  const [selected, setSelected] = React.useState<TileKey>('engagement')
  const [compare, setCompare] = useComparePrevious()

  const glances = React.useMemo(
    (): Glance[] =>
      SHOWN_TILES.flatMap((key): Glance[] => {
        const tile = tiles.find((x) => x.key === key)
        if (!tile) return []
        const note = notes?.[key] ?? null
        const join = (parts: Array<string | null>) => parts.filter(Boolean).join(' · ')
        if (key === 'followers') {
          const gain = tile.pair.current.some((v) => v !== null) ? tile.value : null
          const start = followersNow !== null && gain !== null ? followersNow - gain : null
          const pct = start !== null && start > 0 && gain !== null ? gain / start : null
          const text = followersNow !== null ? changeText(pct) : formatSigned(gain, (v) => fmt(v))
          return [
            {
              key,
              label: tileLabel(tile),
              value: followersNow !== null ? fmt(followersNow) : fmt(gain),
              change: text && gain !== null && gain !== 0 ? { text, up: gain > 0 } : null,
              spark: runningTotal(tile.pair.current, start ?? 0),
              caption: join([
                start !== null && days[0] ? t('tiles.onDate', { value: fmt(start), date: shortDate(days[0]) }) : null,
                note,
              ]),
            },
          ]
        }
        const text = changeText(tile.change)
        return [
          {
            key,
            label: tileLabel(tile),
            value: fmt(tile.value),
            change: text && tile.change ? { text, up: tile.change > 0 } : null,
            spark: [...tile.pair.current],
            caption: join([tile.previous !== null ? t('tiles.before', { value: fmt(tile.previous) }) : t('tiles.noBefore'), note]),
          },
        ]
      }),
    [tiles, followersNow, notes, days, fmt, shortDate, tileLabel, t],
  )

  // The daily read failed or has not answered: nothing to draw, not an empty box.
  if (glances.length === 0) return null
  const tile = tiles.find((x) => x.key === selected) ?? tiles.find((x) => x.key === 'engagement')
  const glance = glances.find((g) => g.key === tile?.key)
  const span = days.length
  const canCompare = !!tile && tile.pair.previous.some((v) => v !== null)
  const hasPrevious = canCompare && compare

  return (
    <section className={cn(BOX, 'flex w-full flex-col')}>
      <div className="grid w-full grid-cols-2 lg:grid-cols-4" role="tablist" aria-label={t('chart.hint')}>
        {glances.map((g, i) => {
          const on = g.key === tile?.key
          return (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setSelected(g.key)}
              className={cn(
                'relative flex min-w-0 cursor-pointer flex-col gap-2 border-rule px-4 py-4 text-left transition-colors md:px-5',
                i % 2 === 0 && 'border-r',
                i < 2 && 'border-b lg:border-b-0',
                i === 1 && 'lg:border-r',
                i === 2 && 'lg:border-r',
                on ? 'bg-white' : 'bg-white hover:bg-band/60',
              )}
            >
              {on && <span className="absolute inset-x-0 top-0 h-[2px] bg-ink" aria-hidden />}
              <span className={cn('flex items-center gap-1.5 truncate font-sans text-[12.5px]', on ? 'text-ink' : 'text-ink-soft')}>
                <Sparkle className="h-[11px] w-[11px] shrink-0 text-ink-faint" aria-hidden />
                {g.label}
              </span>
              <span className="flex min-w-0 flex-col gap-2 xl:flex-row xl:items-end xl:justify-between">
                <span className="flex items-end gap-2">
                  <span
                    className={cn(
                      'font-ibm-plex text-[24px] font-light leading-none tracking-[-0.5px] tabular-nums md:text-[26px]',
                      g.value === fmt(null) ? 'text-ink-faint' : 'text-ink',
                    )}
                  >
                    {g.value}
                  </span>
                  {g.change && (
                    <span className={cn('pb-[2px] font-mono text-[11px] leading-none', g.change.up ? 'text-ok' : 'text-danger')}>
                      {g.change.text}
                    </span>
                  )}
                </span>
                <Sparkline values={g.spark} className="xl:max-w-[110px]" />
              </span>
              <span className="hidden truncate font-sans text-[12px] text-ink-muted md:block">{g.caption || tc('notMeasured')}</span>
            </button>
          )
        })}
      </div>

      {tile && glance && (
        <div className="flex flex-col gap-4 border-t border-rule px-4 pb-4 pt-4 md:px-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2.5">
              <h2 className="font-sans text-[14px] font-medium text-ink">
                {tile.key === 'followers' ? t('chart.followersPerDay') : t('chart.perDay', { metric: glance.label })}
              </h2>
              <span className="hidden font-sans text-[13px] text-ink-muted sm:inline">{t('chart.hint')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-sans text-[12px] text-ink-soft">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: INK }} aria-hidden />
                {tc('thisPeriod', { days: span })}
                <span className="font-mono text-[11.5px] text-ink">{fmt(tile.value)}</span>
              </span>
              {hasPrevious && (
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: PREVIOUS_FILL }} aria-hidden />
                  {tc('previousPeriod', { days: span })}
                  <span className="font-mono text-[11.5px] text-ink">{fmt(tile.previous)}</span>
                </span>
              )}
              {canCompare && <CompareToggle on={compare} onChange={setCompare} label={tc('compare', { days: span })} />}
            </div>
          </div>
          <PairedBars
            key={tile.key}
            current={tile.pair.current}
            previous={hasPrevious ? tile.pair.previous : undefined}
            days={days}
            format={(v) => fmt(v)}
            dateLabel={(d) => shortDate(d)}
            labels={{ current: tc('thisPeriodShort'), previous: tc('previousShort') }}
            emptyText={tc('chartEmpty')}
          />
        </div>
      )}
    </section>
  )
}
