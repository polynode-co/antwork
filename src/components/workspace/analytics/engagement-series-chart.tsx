'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { EngagementDay } from '@/lib/metrics/engagement-series'
import { buildTicks, gapFor } from '@/lib/metrics/chart-axis'

/**
 * Engagement EARNED per day.
 *
 * The chart beside this one plots impressions against the day a post was
 * PUBLISHED, because lifetime totals were the only numbers available — a post
 * that earned thousands of impressions over three weeks appeared as one spike on the
 * day it went out. This plots the difference between consecutive readings, so a
 * bar means "this much arrived on this day".
 *
 * Three states, and keeping them distinct is the whole job:
 *
 *   measured   a reading was taken and the delta is real
 *   spanned    a reading covering several days, drawn hatched — the refresh
 *              tiers sample a post every ~68h once it is a week old, and the
 *              honest rendering of "three days arrived at once" is one marked
 *              bar, not three invented ones
 *   unmeasured no reading. A GAP, never a zero — a zero claims we looked and
 *              found nothing, which is a different and usually false statement
 */
export function EngagementSeriesChart({ series }: { series: EngagementDay[] }) {
  const t = useTranslations('analytics.engagementSeries')
  const [hovered, setHovered] = React.useState<string | null>(null)

  const peak = React.useMemo(
    () => series.reduce((max, day) => Math.max(max, day.engagement ?? 0), 0),
    [series]
  )

  // A window that mixes reach bases cannot show one reach number, so the
  // subtitle says which metric the bars are. Engagement always sums.
  const bases = React.useMemo(
    () => Array.from(new Set(series.map((d) => d.reachBasis).filter(Boolean))) as string[],
    [series]
  )

  const measuredDays = series.filter((d) => d.engagement !== null).length
  const ticks = React.useMemo(() => buildTicks(series.map((d) => d.date)), [series])

  return (
    <div className="flex h-full min-h-[280px] min-w-0 flex-1 flex-col gap-[18px] rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
          <p className="font-sans text-[12px] text-ink-muted">
            {bases.length > 1 ? t('subtitleMixed') : t('subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-3.5">
          {[
            { key: 'measured', className: 'bg-flame' },
            { key: 'spanned', className: 'bg-flame opacity-40' },
            { key: 'unmeasured', className: 'bg-rule' },
          ].map((item) => (
            <span key={item.key} className="flex items-center gap-1.5">
              <span className={cn('h-[9px] w-[9px] rounded-[2px]', item.className)} />
              <span className="font-mono text-[9px] tracking-[0.067em] text-ink-muted">
                {t(item.key)}
              </span>
            </span>
          ))}
        </div>
      </div>

      {measuredDays === 0 ? (
        <div className="flex min-h-[120px] flex-1 items-center justify-center">
          <p className="max-w-[280px] text-center font-sans text-[12px] text-ink-muted">
            {t('empty')}
          </p>
        </div>
      ) : (
        <>
          <div className="flex min-h-[120px] flex-1 items-end" style={{ gap: `${gapFor(series.length)}px` }}>
            {series.map((day) => {
              const value = day.engagement
              const ratio = peak > 0 && value !== null ? value / peak : 0
              // An unmeasured day is a stub at the axis, the same height the
              // sibling chart uses for "did not post" — visibly not a bar.
              const height = value === null ? 3 : Math.max(ratio * 100, 4)
              const spanned = day.spanDays > 1
              const active = hovered === day.date

              return (
                <div
                  key={day.date}
                  className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
                  onMouseEnter={() => setHovered(day.date)}
                  onMouseLeave={() =>
                    setHovered((current) => (current === day.date ? null : current))
                  }
                >
                  {active && (
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-[3px] border-[1.5px] border-ink bg-paper px-2.5 py-1.5 shadow-[0_2px_0_0_theme(colors.lift)]">
                      <div className="font-mono text-[10px] font-semibold tabular-nums text-ink">
                        {new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
                      </div>
                      <div className="font-sans text-[11px] text-ink-muted">
                        {value === null
                          ? t('notMeasured')
                          : spanned
                            ? t('tooltipSpanned', {
                                engagement: value,
                                posts: day.posts,
                                days: day.spanDays,
                              })
                            : t('tooltip', { engagement: value, posts: day.posts })}
                      </div>
                      {value !== null && day.impressions !== null && (
                        <div className="font-sans text-[11px] text-ink-muted">
                          {t('reach', { reach: day.impressions, basis: day.reachBasis ?? '' })}
                        </div>
                      )}
                      {day.degraded && (
                        /* A component of this total could not be read, so the
                           number is of what WAS measured. Saying so is what
                           stops a short total from reading as a low one. */
                        <div className="font-sans text-[11px] text-danger">{t('partial')}</div>
                      )}
                    </div>
                  )}
                  <div
                    className={cn(
                      'w-full rounded-t-[3px] transition-opacity',
                      value === null ? 'bg-rule' : 'bg-flame',
                      // Hatched rather than a different hue: it is the same
                      // measurement, just covering more than one day.
                      spanned && 'opacity-40',
                      active && 'opacity-80'
                    )}
                    style={{ height: `${height}%` }}
                  />
                </div>
              )
            })}
          </div>

          {/* Absolutely positioned — see the sibling chart for why a flex cell
              per day overflows once the window is long. */}
          <div className="relative h-[12px]">
            {ticks.map(({ index, label }) => (
              <span
                key={index}
                className="absolute -translate-x-1/2 font-mono text-[9px] tabular-nums text-[#8C857D]"
                style={{ left: `${((index + 0.5) / series.length) * 100}%` }}
              >
                {label}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
