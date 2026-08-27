'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { DayBucket } from '@/lib/metrics/analytics-summary'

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

  const peak = React.useMemo(
    () => series.reduce((max, day) => Math.max(max, day.impressions), 0),
    [series]
  )

  // Every ~n-th day, so a 90-day window does not print 90 overlapping labels.
  const tickEvery = Math.max(1, Math.ceil(series.length / 12))

  return (
    <div className="flex h-full min-h-[280px] flex-1 flex-col gap-[18px] rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)]">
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

      <div className="flex min-h-[120px] flex-1 items-end gap-[7px]">
        {series.map((day) => {
          // A published day with zero measured impressions still gets a visible
          // stub, so "posted, nothing measurable" is distinguishable from
          // "did not post".
          const ratio = peak > 0 ? day.impressions / peak : 0
          const height = day.posts > 0 ? Math.max(ratio * 100, 4) : 3

          return (
            <div key={day.date} className="flex h-full flex-1 flex-col justify-end" title={t('tooltip', { date: day.date, impressions: day.impressions, posts: day.posts })}>
              <div
                className={cn(
                  'w-full rounded-t-[3px]',
                  day.posts > 0 ? 'bg-flame' : 'bg-rule'
                )}
                style={{ height: `${height}%` }}
              />
            </div>
          )
        })}
      </div>

      <div className="flex gap-[7px]">
        {series.map((day, i) => (
          <div key={day.date} className="flex flex-1 justify-center">
            <span className="font-mono text-[9px] text-[#8C857D] tabular-nums">
              {i % tickEvery === 0 ? Number(day.date.slice(8, 10)) : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
