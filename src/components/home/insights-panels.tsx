'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import { homeCard } from '@/components/home/card'
import type { Pulse, PulseMetric } from '@/lib/home/insights'

export type PulseRange = 7 | 30 | 90

const RANGES: PulseRange[] = [7, 30, 90]

/**
 * Four numbers about the window, each with a one-line reading of it. The line
 * is the point: a tile that only says "6,240" leaves the user to work out
 * whether that is good.
 */
export function PulseSection({
  pulse,
  range,
  onRange,
  base,
  locale,
}: {
  pulse: Pulse
  range: PulseRange
  onRange: (r: PulseRange) => void
  base: string
  locale: string
}) {
  const t = useTranslations('home.pulse')
  const num = new Intl.NumberFormat(locale)
  const weekday = (d: number) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2026, 0, 4 + d))

  const tiles: Array<{ key: string; metric: PulseMetric; value: string; note: string }> = [
    {
      key: 'reached',
      metric: pulse.reached,
      value: num.format(pulse.reached.value),
      note: pulse.topPlatform
        ? t('notes.topPlatform', {
            platform: getPlatformDisplayName(pulse.topPlatform.platform),
            share: Math.round(pulse.topPlatform.share * 100),
          })
        : t('notes.reachedBasis'),
    },
    {
      key: 'engagements',
      metric: pulse.engagements,
      value: num.format(pulse.engagements.value),
      note:
        pulse.medianRate !== null
          ? t('notes.medianRate', { rate: pulse.medianRate.toFixed(1) })
          : t('notes.engagementsBasis'),
    },
    {
      key: 'posts',
      metric: pulse.posts,
      value: num.format(pulse.posts.value),
      note: pulse.busiestWeekday !== null ? t('notes.busiest', { day: weekday(pulse.busiestWeekday) }) : t('notes.postsBasis'),
    },
    {
      key: 'daysPosted',
      metric: pulse.daysPosted,
      value: t('ofDays', { value: pulse.daysPosted.value, range }),
      note: t('notes.daysBasis'),
    },
  ]

  return (
    <section aria-labelledby="pulse-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 id="pulse-title" className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-warm">
          {t('title', { range })}
        </h2>
        <div className="flex items-center gap-3">
          <div className="flex p-[3px] gap-0.5 border border-[#D8D3C9] rounded-[4px]" role="group" aria-label={t('rangeLabel')}>
            {RANGES.map(r => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => onRange(r)}
                className={cn(
                  'px-3 py-[5px] rounded-[3px] font-sans text-[12px] font-semibold transition-colors',
                  range === r ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink'
                )}
              >
                {t('days', { count: r })}
              </button>
            ))}
          </div>
          <Link href={`${base}/analytics` as never} className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink">
            {t('analytics')} →
          </Link>
        </div>
      </div>

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map(({ key, metric, value, note }) => (
          <div key={key} className={cn(homeCard, 'p-[18px] flex flex-col gap-2.5')}>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-warm">
              {t(`tiles.${key}`)}
            </span>
            <div className="flex items-end justify-between gap-2">
              <span className="font-sans text-[26px] font-bold leading-none text-ink tabular-nums">{value}</span>
              <Delta metric={metric} />
            </div>
            <Bars series={metric.series} />
            <p className="font-sans text-[12px] leading-[1.4] text-ink-soft">{note}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function Delta({ metric }: { metric: PulseMetric }) {
  const t = useTranslations('home.pulse')
  if (metric.previous === 0) {
    return metric.value > 0 ? <span className="font-sans text-[12px] font-semibold text-ink-faint">{t('new')}</span> : null
  }
  const pct = Math.round(((metric.value - metric.previous) / metric.previous) * 100)
  return (
    <span className={cn('font-sans text-[12px] font-semibold tabular-nums', pct >= 0 ? 'text-ok' : 'text-ink-muted')}>
      {t('delta', { sign: pct >= 0 ? '+' : '−', pct: Math.abs(pct) })}
    </span>
  )
}

function Bars({ series }: { series: number[] }) {
  const max = Math.max(...series, 0)
  return (
    <div className="flex items-end gap-[3px] h-7" aria-hidden>
      {series.map((v, i) => (
        <span
          key={i}
          className={cn('flex-1 rounded-[1px]', i === series.length - 1 && v > 0 ? 'bg-flame' : 'bg-[#D8D3C9]')}
          style={{ height: max > 0 ? `${Math.max(2, Math.round((v / max) * 28))}px` : '2px' }}
        />
      ))}
    </div>
  )
}
