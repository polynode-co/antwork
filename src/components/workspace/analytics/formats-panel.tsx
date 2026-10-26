'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { PerformanceRow } from '@/lib/metrics/performance'
import type { PostFormat } from '@/lib/metrics/post-format'
import { formatAverages, type FormatAverage } from '@/lib/metrics/analytics-overview'
import type { KeyMetric } from '@/lib/metrics/key-metric'
import { AnalyticsPanel, METRIC_LABEL, useCompact, useMetricLabel } from './analytics-ui'

/**
 * One colour per format, fixed, so a format reads the same on every account
 * whatever its rank. Flame is video, the brand slot. Checked with the dataviz
 * validator against the paper surface, all pairs: lightness band, chroma
 * floor, CVD separation (worst ΔE 11.4 protan) and the normal-vision floor
 * pass; contrast is under 3:1, so every segment is also named in the legend.
 */
export const FORMAT_COLOR: Record<PostFormat, string> = {
  video: '#FF6D1F',
  image: '#1c5cab',
  carousel: '#1baf7a',
  text: '#9085e9',
}

interface Slice extends FormatAverage {
  /** What the format earned in total: its average over its measured posts. */
  total: number
  share: number
}

function slicesFrom(averages: FormatAverage[]): Slice[] {
  const withTotals = averages.map((a) => ({ ...a, total: a.average * a.posts }))
  const sum = withTotals.reduce((s, a) => s + a.total, 0)
  return withTotals.map((a) => ({ ...a, share: sum > 0 ? a.total / sum : 0 }))
}

/**
 * What works here, as a donut: each format's share of everything this account
 * earned on its key metric, with the average per post beside it.
 *
 * The donut is the share, a part of a whole; the average is in the legend and
 * the centre, because averages do not add up and a donut of them would lie.
 * The centre names the best format by average (what "works"), or the one under
 * the pointer.
 */
export function FormatsPanel({
  rows,
  keyMetric,
  follows,
  className,
}: {
  rows: PerformanceRow[]
  keyMetric: KeyMetric | null
  follows: boolean
  className?: string
}) {
  const t = useTranslations('analytics.v2.formats')
  const tFormat = useTranslations('analytics.v2.format')
  const fmt = useCompact()
  const label = useMetricLabel()
  const [focus, setFocus] = React.useState<PostFormat | null>(null)

  const averages = keyMetric ? formatAverages(rows, keyMetric) : []
  const slices = slicesFrom(averages)
  const followAverages = follows && keyMetric !== 'follows' ? formatAverages(rows, 'follows') : []
  const shown = slices.find((s) => s.format === focus) ?? slices[0]

  return (
    <AnalyticsPanel
      title={t('title')}
      note={keyMetric ? t('sub', { metric: label(keyMetric, undefined, true) }) : t('subPlain')}
      className={className}
      bodyClassName="justify-center"
    >
      {!keyMetric || slices.length === 0 ? (
        <p className="px-5 py-8 font-sans text-[13px] leading-[1.5] text-ink-muted">{t('empty')}</p>
      ) : (
        <div className="flex flex-col items-center gap-5 px-5 py-5" onMouseLeave={() => setFocus(null)}>
          <div className="relative h-[176px] w-[176px]">
            <Donut slices={slices} focus={focus} onFocus={setFocus} label={(s) => tFormat(s.format)} />
            {shown && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-sans text-[11.5px] text-ink-muted">{focus ? t('centreFocus') : t('centreBest')}</span>
                <span className="font-sans text-[16px] font-semibold leading-tight text-ink">{tFormat(shown.format)}</span>
                <span className="font-ibm-plex text-[22px] font-light leading-tight text-ink tabular-nums">
                  {fmt(shown.average, keyMetric)}
                </span>
                <span className="font-sans text-[11px] text-ink-muted">{t('perPost')}</span>
              </div>
            )}
          </div>

          <ul className="flex w-full flex-col">
            {slices.map((s) => (
              <li key={s.format}>
                <button
                  type="button"
                  onMouseEnter={() => setFocus(s.format)}
                  onFocus={() => setFocus(s.format)}
                  onClick={() => setFocus(s.format)}
                  className={cn(
                    'grid w-full grid-cols-[12px_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 rounded-[3px] px-2 py-1.5 text-left transition-opacity hover:bg-band',
                    focus && focus !== s.format && 'opacity-50',
                  )}
                >
                  <span aria-hidden className="h-3 w-3 rounded-[2px]" style={{ backgroundColor: FORMAT_COLOR[s.format] }} />
                  <span className="truncate font-sans text-[13px] font-semibold text-ink">{tFormat(s.format)}</span>
                  <span className="font-sans text-[13px] font-semibold text-ink tabular-nums">{Math.round(s.share * 100)}%</span>
                  <span className="w-[112px] text-right font-sans text-[11.5px] text-ink-muted tabular-nums">
                    {t('legendLine', { average: fmt(s.average, keyMetric), count: s.posts })}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {followAverages.length > 0 && (
            <p className="w-full border-t border-rule pt-3 font-sans text-[12px] leading-[1.5] text-ink-soft">
              <span className={METRIC_LABEL}>{label('follows')}</span>{' '}
              {followAverages.map((a) => `${tFormat(a.format)} ${fmt(a.average, 'follows')}`).join(' · ')}{' '}
              <span className="text-ink-muted">{t('perPost')}</span>
            </p>
          )}
        </div>
      )}
    </AnalyticsPanel>
  )
}

/** Degrees of surface left between two segments: the 2px gap at this size. */
const GAP_DEG = 2.4
const R = 40
const STROKE = 14

function point(angle: number): [number, number] {
  const rad = ((angle - 90) * Math.PI) / 180
  return [50 + R * Math.cos(rad), 50 + R * Math.sin(rad)]
}

function arc(from: number, to: number): string {
  const [x0, y0] = point(from)
  const [x1, y1] = point(to)
  return `M ${x0} ${y0} A ${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`
}

function Donut({
  slices,
  focus,
  onFocus,
  label,
}: {
  slices: Slice[]
  focus: PostFormat | null
  onFocus: (format: PostFormat) => void
  label: (slice: Slice) => string
}) {
  const visible = slices.filter((s) => s.share > 0)
  const gap = visible.length > 1 ? GAP_DEG : 0
  let at = 0
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full" role="img" aria-label={visible.map((s) => `${label(s)} ${Math.round(s.share * 100)}%`).join(', ')}>
      <circle cx="50" cy="50" r={R} fill="none" stroke="#F4EFE7" strokeWidth={STROKE} />
      {visible.length === 1 ? (
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke={FORMAT_COLOR[visible[0].format]}
          strokeWidth={STROKE}
          onMouseEnter={() => onFocus(visible[0].format)}
        />
      ) : (
        visible.map((s) => {
          const from = at + gap / 2
          const to = at + s.share * 360 - gap / 2
          at += s.share * 360
          if (to <= from) return null
          return (
            <path
              key={s.format}
              d={arc(from, to)}
              fill="none"
              stroke={FORMAT_COLOR[s.format]}
              strokeWidth={focus === s.format ? STROKE + 3 : STROKE}
              className={cn('cursor-pointer transition-opacity', focus && focus !== s.format && 'opacity-35')}
              onMouseEnter={() => onFocus(s.format)}
              onClick={() => onFocus(s.format)}
            />
          )
        })
      )}
    </svg>
  )
}
