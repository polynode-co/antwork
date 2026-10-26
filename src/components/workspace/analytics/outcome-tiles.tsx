'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { SHOWN_TILES, type OutcomeTile, type TileKey } from '@/lib/metrics/analytics-overview'
import { sparkRanges } from '@/lib/metrics/analytics-buckets'
import { cn } from '@/lib/utils'
import { ChangeText, formatChange, formatSigned, SparkBars, useBarTip, useCompact, useMetricLabel } from './analytics-ui'

const names = (platforms: string[]) => platforms.map(getPlatformDisplayName).join(', ')

/** The line under a tile, and under its big chart: which networks its number counts. */
export function useTileSource() {
  const t = useTranslations('analytics.v2.tiles')
  const label = useMetricLabel()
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

/**
 * The outcomes a one-brand operator posts for, left to right as `SHOWN_TILES`:
 * people reached, engagement, new followers, and content worth keeping. Each
 * tile is what
 * was EARNED in the window, beside the window before, with the networks it
 * counted named underneath, because "312 visits" reads differently once you
 * know Instagram does not report link clicks.
 *
 * Each tile is a button: selecting one draws its history in the big chart
 * under the row, which starts on the first tile.
 */
export function OutcomeTiles({
  tiles,
  days,
  dayKeys,
  selected,
  onSelect,
}: {
  tiles: OutcomeTile[]
  days: number
  /** The window's days, YYYY-MM-DD, to name what each bar covers. */
  dayKeys: string[]
  selected: TileKey
  onSelect: (key: TileKey) => void
}) {
  const t = useTranslations('analytics.v2.tiles')
  const fmt = useCompact()
  const barTip = useBarTip()
  const ranges = sparkRanges(dayKeys)
  const shown = SHOWN_TILES.map((key) => tiles.find((tile) => tile.key === key)).filter(
    (tile): tile is OutcomeTile => Boolean(tile),
  )

  const source = useTileSource()

  return (
    <div className="grid w-full grid-cols-1 gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
      {shown.map((tile) => {
        const value =
          tile.key === 'followers' ? (formatSigned(tile.value, (v) => fmt(v)) ?? fmt(null)) : fmt(tile.value)
        const change = formatChange(tile.change)
        const show = (v: number | null) =>
          tile.key === 'followers' ? formatSigned(v, (n) => fmt(n)) : v === null ? null : fmt(v)
        return (
          <button
            key={tile.key}
            type="button"
            aria-pressed={tile.key === selected}
            onClick={() => onSelect(tile.key)}
            className={cn(
              'flex min-w-0 flex-col gap-3 px-5 pb-4 pt-5 text-left transition-colors',
              tile.key === selected ? 'bg-flame-tint shadow-[inset_0_0_0_1.5px_#FF6D1F]' : 'bg-paper hover:bg-band',
            )}
          >
            <div className="flex flex-col gap-0.5">
              <h3 className="font-sans text-[15px] font-semibold leading-tight text-ink">{t(`${tile.key}.label`)}</h3>
              <span className="font-sans text-[12.5px] text-ink-muted">{t(`${tile.key}.question`)}</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="font-ibm-plex text-[36px] font-light leading-none tracking-[-0.03em] text-ink tabular-nums sm:text-[42px]">
                {value}
              </span>
              <span className="flex min-h-[20px] flex-wrap items-center gap-1.5">
                {change ? (
                  <>
                    <ChangeText text={change} direction={tile.change} />
                    <span className="font-sans text-[11.5px] text-ink-muted">{t('vsPrevious', { days })}</span>
                  </>
                ) : (
                  <span className="font-sans text-[11.5px] text-ink-muted">{t('noComparison')}</span>
                )}
              </span>
            </div>
            <SparkBars
              values={tile.bars}
              tips={tile.bars.map((v, i) => (ranges[i] ? barTip(ranges[i], show(v)) : ''))}
            />
            <span className="font-sans text-[11.5px] leading-[1.45] text-ink-muted">{source(tile)}</span>
          </button>
        )
      })}
    </div>
  )
}
