'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { DayBucket } from '@/lib/metrics/analytics-summary'
import { buildTicks, gapFor } from '@/lib/metrics/chart-axis'

/**
 * Impressions per day, with the empty days drawn as empty days.
 *
 * The chart this replaces plotted a 7-day rolling AVERAGE, which turned a
 * sparse publishing history into a smooth line hovering near zero — the origin
 * of the notorious 0.6 on the y-axis. Here a day you did not publish is a flat
 * grey stub, which is both the honest rendering and the actionable one.
 */

export function DailyImpressionsChart({ series }: { series: DayBucket[] }) {
  const t = useTranslations('analytics.daily')

  const [hovered, setHovered] = React.useState<string | null>(null)

  const peak = React.useMemo(
    () => series.reduce((max, day) => Math.max(max, day.impressions), 0),
    [series]
  )

  const ticks = React.useMemo(() => buildTicks(series.map((d) => d.date)), [series])

  return (
    <div className="flex h-full min-h-[280px] min-w-0 flex-1 flex-col gap-[18px] rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
          <p className="font-sans text-[12px] text-ink-muted">{t('subtitle')}</p>
        </div>
        <div className="flex items-center gap-3.5">
          {[
            { key: 'published', className: 'bg-flame' },
            { key: 'noPost', className: 'bg-rule' },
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

      <div className="flex min-h-[120px] flex-1 items-end" style={{ gap: `${gapFor(series.length)}px` }}>
        {series.map((day) => {
          // A published day with zero measured impressions still gets a visible
          // stub, so "posted, nothing measurable" is distinguishable from
          // "did not post".
          const ratio = peak > 0 ? day.impressions / peak : 0
          const height = day.posts > 0 ? Math.max(ratio * 100, 4) : 3

          const active = hovered === day.date

          return (
            <div
              key={day.date}
              className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
              onMouseEnter={() => setHovered(day.date)}
              onMouseLeave={() => setHovered((current) => (current === day.date ? null : current))}
            >
              {active && (
                /* Positioned on the bar rather than the cursor: it must not sit
                   under the pointer, or moving toward it dismisses it. */
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-[3px] border-[1.5px] border-ink bg-paper px-2.5 py-1.5 shadow-[0_2px_0_0_theme(colors.lift)]">
                  <div className="font-mono text-[10px] font-semibold text-ink tabular-nums">
                    {new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}
                  </div>
                  <div className="font-sans text-[11px] text-ink-muted">
                    {day.posts === 0
                      ? t('noPostThatDay')
                      : t('tooltip', { impressions: day.impressions, posts: day.posts })}
                  </div>
                </div>
              )}
              <div
                className={cn(
                  'w-full rounded-t-[3px] transition-opacity',
                  day.posts > 0 ? 'bg-flame' : 'bg-rule',
                  active && 'opacity-80'
                )}
                style={{ height: `${height}%` }}
              />
            </div>
          )
        })}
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
