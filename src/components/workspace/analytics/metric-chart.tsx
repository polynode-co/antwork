'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { SHOWN_TILES, type OutcomeTile, type TileKey } from '@/lib/metrics/analytics-overview'
import { ChartCard, Legend, Segments, toneOf, type Kpi } from './analytics-cards'
import { FLAME, LineChart, PREVIOUS_LINE } from './charts'
import { formatChange, formatSigned, useCompact, useMetricLabel, useShortDate } from './analytics-ui'

/**
 * The four outcomes (followers, reach, engagement, saves and shares) as
 * scorecards and as the big chart, for all accounts or for one.
 *
 * Followers chart as a running total: the count when one exists, else the
 * followers gained since the window began. The other three chart per day.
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

export interface MetricSeries {
  current: Values
  previous: Values
}

function seriesFor(tile: OutcomeTile, followersNow: number | null): MetricSeries {
  if (tile.key !== 'followers') return { current: [...tile.pair.current], previous: [...tile.pair.previous] }
  const net = tile.value ?? 0
  const prevNet = tile.previous ?? 0
  if (followersNow === null) {
    return { current: runningTotal(tile.pair.current, 0), previous: runningTotal(tile.pair.previous, 0) }
  }
  const start = followersNow - net
  return {
    current: runningTotal(tile.pair.current, start),
    previous: runningTotal(tile.pair.previous, start - prevNet),
  }
}

export function useTileSource() {
  const t = useTranslations('analytics.v2.tiles')
  const label = useMetricLabel()
  const names = (list: string[]) => list.map(getPlatformDisplayName).join(', ')
  return (tile: OutcomeTile): string => {
    if (tile.networks.length === 0) return t('none')
    const on = names(tile.networks)
    switch (tile.key) {
      case 'followers':
        return t('followersOn', { networks: on })
      case 'visits':
        return t('visitsOn', { networks: on })
      case 'engagement':
        return t('engagementOn', { networks: on })
      case 'savesShares':
        return t('savesSharesOn', { networks: on })
      case 'reach': {
        const counted = t('reachOn', { basis: label('impressions', tile.basis), networks: on })
        return tile.excluded?.length ? `${counted}. ${t('notAdded', { networks: names(tile.excluded) })}` : counted
      }
    }
  }
}

/** The tile's name: "Reach" across accounts, the network's own word ("Views") on one. */
export function useTileLabel(own: boolean) {
  const t = useTranslations('analytics.v2.tiles')
  const label = useMetricLabel()
  return (tile: OutcomeTile) => (own && tile.key === 'reach' && tile.basis ? label('impressions', tile.basis) : t(`${tile.key}.label`))
}

export function useKpis(tiles: OutcomeTile[], followersNow: number | null, own: boolean): Kpi[] {
  const t = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const tileLabel = useTileLabel(own)
  return React.useMemo(
    () =>
      SHOWN_TILES.flatMap((key): Kpi[] => {
        const tile = tiles.find((x) => x.key === key)
        if (!tile) return []
        const series = seriesFor(tile, followersNow)
        if (key === 'followers') {
          const gain = tile.pair.current.some((v) => v !== null) ? tile.value : null
          const signed = formatSigned(gain, (v) => fmt(v))
          const shown = followersNow ?? gain
          return [
            {
              key,
              label: tileLabel(tile),
              value: followersNow !== null ? fmt(followersNow) : (signed ?? fmt(null)),
              delta: followersNow !== null && signed ? { text: signed, tone: toneOf(gain) } : null,
              spark: series.current,
              note: shown === null ? t('notMeasured') : undefined,
            },
          ]
        }
        const change = formatChange(tile.change)
        return [
          {
            key,
            label: tileLabel(tile),
            value: fmt(tile.value),
            delta: change ? { text: change, tone: toneOf(tile.change) } : null,
            spark: series.current,
            note: tile.value === null ? t('notMeasured') : undefined,
          },
        ]
      }),
    [tiles, followersNow, fmt, tileLabel, t],
  )
}

/**
 * The page's big chart: the selected outcome, this window against the one
 * before, with the networks it counted said underneath.
 */
export function MetricChartCard({
  tiles,
  selected,
  onSelect,
  followersNow,
  days,
  own,
  title,
}: {
  tiles: OutcomeTile[]
  selected: TileKey
  onSelect: (key: TileKey) => void
  followersNow: number | null
  days: string[]
  own: boolean
  title?: string
}) {
  const t = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const source = useTileSource()
  const tileLabel = useTileLabel(own)
  const tile = tiles.find((x) => x.key === selected) ?? tiles.find((x) => x.key === SHOWN_TILES[0])
  if (!tile) return null
  const series = seriesFor(tile, followersNow)
  const span = days.length
  const hasPrevious = series.previous.some((v) => v !== null)
  const switchable = SHOWN_TILES.flatMap((key) => {
    const x = tiles.find((y) => y.key === key)
    return x ? [{ key, label: tileLabel(x) }] : []
  })
  return (
    <ChartCard
      title={title ?? (tile.key === 'followers' && followersNow !== null ? t('totalFollowers') : tileLabel(tile))}
      actions={
        <>
          {own && <Segments items={switchable} value={tile.key} onChange={onSelect} />}
          <Legend
            items={[
              { label: t('thisPeriod', { days: span }), color: FLAME, line: true },
              ...(hasPrevious ? [{ label: t('previousPeriod', { days: span }), color: PREVIOUS_LINE, line: true }] : []),
            ]}
          />
        </>
      }
    >
      <LineChart
        current={series.current}
        previous={hasPrevious ? series.previous : undefined}
        days={days}
        format={(v) => fmt(v)}
        dateLabel={(d) => (d ? shortDate(d) : '')}
        emptyText={t('chartEmpty')}
        labels={{ current: t('thisPeriodShort'), previous: t('previousShort') }}
      />
      <p className="font-sans text-[12px] text-ink-faint">{source(tile)}</p>
    </ChartCard>
  )
}
