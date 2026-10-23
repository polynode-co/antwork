'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { SHOWN_TILES, type OutcomeTile } from '@/lib/metrics/analytics-overview'
import { sparkRanges } from '@/lib/metrics/analytics-buckets'
import { ChangeText, formatChange, formatSigned, SparkBars, useBarTip, useCompact, useMetricLabel } from './analytics-ui'

const names = (platforms: string[]) => platforms.map(getPlatformDisplayName).join(', ')

/**
 * The outcomes a one-brand operator posts for, left to right as `SHOWN_TILES`:
 * people reached, engagement, new followers, and content worth keeping. Each
 * tile is what
 * was EARNED in the window, beside the window before, with the networks it
 * counted named underneath, because "312 visits" reads differently once you
 * know Instagram does not report link clicks.
 */
export function OutcomeTiles({
  tiles,
  days,
  dayKeys,
}: {
  tiles: OutcomeTile[]
  days: number
  /** The window's days, YYYY-MM-DD, to name what each bar covers. */
  dayKeys: string[]
}) {
  const t = useTranslations('analytics.v2.tiles')
  const fmt = useCompact()
  const label = useMetricLabel()
  const barTip = useBarTip()
  const ranges = sparkRanges(dayKeys)
  const shown = SHOWN_TILES.map((key) => tiles.find((tile) => tile.key === key)).filter(
    (tile): tile is OutcomeTile => Boolean(tile),
  )

  const source = (tile: OutcomeTile): string => {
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

  return (
    <div className="grid w-full grid-cols-1 gap-px border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
      {shown.map((tile) => {
        const value =
          tile.key === 'followers' ? (formatSigned(tile.value, (v) => fmt(v)) ?? fmt(null)) : fmt(tile.value)
        const change = formatChange(tile.change)
        const show = (v: number | null) =>
          tile.key === 'followers' ? formatSigned(v, (n) => fmt(n)) : v === null ? null : fmt(v)
        return (
          <div key={tile.key} className="flex min-w-0 flex-col gap-3 bg-paper px-5 pb-4 pt-5">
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
          </div>
        )
      })}
    </div>
  )
}
