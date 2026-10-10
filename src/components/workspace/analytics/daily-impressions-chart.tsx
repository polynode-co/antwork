'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { ImpressionsDay } from '@/lib/metrics/daily-impressions'
import { buildTicks, gapFor } from '@/lib/metrics/chart-axis'
import { ChartTooltip } from '@/components/workspace/analytics/chart-tooltip'

/**
 * Impressions EARNED per day, in UTC.
 *
 * This chart used to put each post's lifetime impressions on the day it was
 * published, so a post that kept earning for a week was one bar and then
 * nothing, and the chart disagreed with LinkedIn's own daily view on every day
 * but the publish one. Each bar is now what arrived that day: the platform's own
 * daily figure where it has one (LinkedIn, Facebook, Instagram reach,
 * Pinterest), the snapshot estimate for everything else (see
 * `buildDailyImpressions`).
 *
 * Publishing days are a dot under the bar rather than the bar's colour, since a
 * day's impressions mostly come from earlier posts.
 *
 *   exact       platform figure, solid
 *   estimated   from post readings, faded; a reading spanning several days is
 *               booked on the day it was taken and says so in the tooltip
 *   unmeasured  a stub at the axis, never a zero
 */
export function DailyImpressionsChart({ series }: { series: ImpressionsDay[] }) {
  const t = useTranslations('analytics.daily')
  const [hovered, setHovered] = React.useState<string | null>(null)

  const peak = React.useMemo(
    () => series.reduce((max, day) => Math.max(max, day.impressions ?? 0), 0),
    [series]
  )

  const ticks = React.useMemo(() => buildTicks(series.map((d) => d.date)), [series])
  const anyEstimated = series.some((d) => d.source === 'estimated' || d.source === 'mixed')

  // Brand names are not translated; Instagram's figure is reach, and says so.
  const platformNames = (platforms: string[]) =>
    platforms
      .map((p) =>
        p === 'instagram'
          ? t('instagramReach')
          : ({ linkedin: 'LinkedIn', facebook: 'Facebook', pinterest: 'Pinterest' } as Record<string, string>)[p] ?? p
      )
      .join(', ')

  return (
    <div className="flex h-full min-h-[280px] min-w-0 flex-1 flex-col gap-[18px] rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
          <p className="font-sans text-[12px] text-ink-muted">{t('subtitle')}</p>
        </div>
        <div className="flex items-center gap-3.5">
          <span className="flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-ink" />
            <span className="font-mono text-[9px] tracking-[0.067em] text-ink-muted">{t('published')}</span>
          </span>
          {anyEstimated && (
            <span className="flex items-center gap-1.5">
              <span className="h-[9px] w-[9px] rounded-[2px] bg-flame opacity-40" />
              <span className="font-mono text-[9px] tracking-[0.067em] text-ink-muted">{t('estimated')}</span>
            </span>
          )}
        </div>
      </div>

      <div className="flex min-h-[120px] flex-1 items-end" style={{ gap: `${gapFor(series.length)}px` }}>
        {series.map((day, index) => {
          const value = day.impressions
          const ratio = peak > 0 && value !== null ? value / peak : 0
          const height = value === null ? 3 : Math.max(ratio * 100, 2)
          const estimated = day.source === 'estimated'
          const active = hovered === day.date

          return (
            <div
              key={day.date}
              className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
              onMouseEnter={() => setHovered(day.date)}
              onMouseLeave={() => setHovered((current) => (current === day.date ? null : current))}
            >
              {active && (
                <ChartTooltip index={index} count={series.length}>
                  <div className="font-mono text-[10px] font-semibold text-ink tabular-nums">
                    {new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}
                  </div>
                  <div className="font-sans text-[11px] text-ink-muted">
                    {value === null ? t('notMeasured') : t('tooltip', { impressions: value })}
                  </div>
                  {day.source && (
                    <div className="font-sans text-[11px] text-ink-muted">
                      {day.source === 'platform'
                        ? t('sourcePlatform', { platforms: platformNames(day.platforms) })
                        : day.source === 'mixed'
                          ? t('sourceMixed', { platforms: platformNames(day.platforms) })
                          : day.spanDays > 1
                            ? t('sourceSpanned', { days: day.spanDays })
                            : t('sourceEstimated')}
                    </div>
                  )}
                  {day.published > 0 && (
                    <div className="font-sans text-[11px] text-ink-muted">
                      {t('publishedThatDay', { posts: day.published })}
                    </div>
                  )}
                </ChartTooltip>
              )}
              <div
                className={cn(
                  'w-full rounded-t-[3px] transition-opacity',
                  value === null ? 'bg-rule' : 'bg-flame',
                  estimated && 'opacity-40',
                  active && 'opacity-80'
                )}
                style={{ height: `${height}%` }}
              />
            </div>
          )
        })}
      </div>

      {/* Publishing days, one dot per day that had a post, under its bar. */}
      <div className="relative -mt-[12px] h-[6px]">
        {series.map((day, index) =>
          day.published > 0 ? (
            <span
              key={day.date}
              className="absolute h-[6px] w-[6px] -translate-x-1/2 rounded-full bg-ink"
              style={{ left: `${((index + 0.5) / series.length) * 100}%` }}
            />
          ) : null
        )}
      </div>

      {/* Absolutely positioned, NOT one flex cell per day.
          As a flex row each label sat in a cell `(width - gaps) / n` wide — 3px
          on a 90-day window — so a two-digit number overflowed its cell and the
          last one escaped the panel entirely. Position is a percentage of the
          series instead, which is independent of how many days there are. */}
      <div className="relative h-[12px]">
        {ticks.map(({ index, label }) => (
          <span
            key={index}
            className="absolute -translate-x-1/2 font-mono text-[9px] text-[#8C857D] tabular-nums"
            style={{ left: `${((index + 0.5) / series.length) * 100}%` }}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
