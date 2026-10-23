'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { formatRate, MIN_POSTS_FOR_BEST, TIME_BANDS, WEEKDAYS, type SlotHeatmap } from '@/lib/metrics/analytics-summary'
import { AnalyticsPanel } from './analytics-ui'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/** The frame's ramp, coolest first. */
const RAMP = ['#FFD9C2', '#FFB48A', '#FF8A4F'] as const

/**
 * Engagement rate by weekday and four-hour band, days down the side as drawn.
 *
 * A slot with no posts is EMPTY, not cold: "you never posted then" is not
 * "nobody engaged then", and on a small workspace most cells are the first.
 * The best slot is named only once it has `MIN_POSTS_FOR_BEST` posts, so one
 * lucky post does not become a scheduling rule.
 */
export function SlotHeatmapPanel({
  heatmap,
  title,
  note,
  className,
}: {
  heatmap: SlotHeatmap
  title: string
  note: string
  className?: string
}) {
  const t = useTranslations('analytics.v2.timing')
  const tDay = useTranslations('analytics.heatmap.dayLong')

  const cellFor = (weekday: number, bandKey: string) =>
    heatmap.slots.find((s) => s.weekday === weekday && s.bandKey === bandKey)
  const bestBand = heatmap.best ? TIME_BANDS.find((b) => b.key === heatmap.best?.bandKey) : undefined

  return (
    <AnalyticsPanel title={title} note={note} className={className}>
      <div className="flex flex-col gap-1.5 px-4 py-4 sm:px-5">
        <div className="flex gap-1">
          <span className="w-11 shrink-0" />
          {TIME_BANDS.map((band) => (
            <span key={band.key} className="flex-1 text-center font-sans text-[11px] font-medium text-ink-muted tabular-nums">
              {t('band', { from: String(band.startHour).padStart(2, '0'), to: String(band.endHour).padStart(2, '0') })}
            </span>
          ))}
        </div>
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="flex items-center gap-1">
            <span className="w-11 shrink-0 font-sans text-[12px] font-semibold text-ink-soft">
              {tDay(DAY_KEYS[weekday]).slice(0, 3)}
            </span>
            {TIME_BANDS.map((band) => {
              const slot = cellFor(weekday, band.key)
              const empty = !slot || slot.rate === null
              const share = !empty && heatmap.peak ? (slot.rate as number) / heatmap.peak : 0
              const best = Boolean(
                heatmap.best && slot && heatmap.best.weekday === slot.weekday && heatmap.best.bandKey === slot.bandKey,
              )
              return (
                <span
                  key={band.key}
                  title={
                    empty
                      ? t('cellEmpty')
                      : t('cell', { rate: formatRate(slot.rate), count: slot.posts })
                  }
                  className={cn(
                    'flex h-[26px] flex-1 items-center justify-center',
                    empty && 'border border-dashed border-rule bg-[#F4EFE7]',
                  )}
                  style={
                    empty
                      ? undefined
                      : { backgroundColor: best ? '#FF6D1F' : RAMP[Math.min(RAMP.length - 1, Math.floor(share * RAMP.length))] }
                  }
                >
                  {best && <span className="font-mono text-[9px] text-white">{t('best')}</span>}
                </span>
              )
            })}
          </div>
        ))}
        <p className="pt-2 font-sans text-[12.5px] leading-[1.5] text-ink-soft">
          {heatmap.best && bestBand
            ? t('note', {
                day: tDay(DAY_KEYS[heatmap.best.weekday]),
                from: bestBand.startHour,
                to: bestBand.endHour,
                rate: formatRate(heatmap.best.rate),
                count: heatmap.best.posts,
              })
            : t('noBest', { min: MIN_POSTS_FOR_BEST })}
        </p>
      </div>
    </AnalyticsPanel>
  )
}
