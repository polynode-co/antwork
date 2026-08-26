'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { segmentInGroup } from '@/components/ui/app-page'
import { inputClass } from '@/components/ui/app-surface'
import type { Granularity } from '@/lib/metrics/trend'

/**
 * What window the page reports on, and how finely the trend buckets it.
 *
 * Presets cover the common asks; `custom` exists because "how did the launch
 * month go" is a question about a specific fortnight and no preset ever lands
 * on it. The range is expressed as two dates rather than a day count, so a
 * bookmarked or shared URL keeps meaning the same thing tomorrow.
 *
 * Rendered as fragments so the page's toolbar owns the layout: the picker used
 * to be a right-aligned column of its own, which is how the header ended up
 * with three separately-aligned control clusters and no common edge.
 *
 * The granularity toggle deliberately offers only week and month. A daily
 * bucket over a workspace with few published posts
 * is mostly structural zeros, and averaging it is what produced the `0.6` on
 * the chart this page replaced. Week is hidden on long spans, where it would
 * turn the axis into a picket fence of one-post bars.
 */

export interface DateRange {
  from: string // YYYY-MM-DD
  to: string // YYYY-MM-DD
}

export const PRESETS = [7, 30, 90, 365] as const

export function rangeForDays(days: number): DateRange {
  const to = new Date()
  const from = new Date(to)
  from.setDate(from.getDate() - (days - 1))
  return { from: iso(from), to: iso(to) }
}

export function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function daysIn(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / 864e5) + 1
}

export function RangePicker({
  range,
  onChange,
  granularity,
  onGranularityChange,
}: {
  range: DateRange
  onChange: (range: DateRange) => void
  granularity: Granularity
  onGranularityChange: (g: Granularity) => void
}) {
  const t = useTranslations('analytics')
  const [custom, setCustom] = React.useState(false)

  const activePreset = PRESETS.find((p) => {
    const r = rangeForDays(p)
    return r.from === range.from && r.to === range.to
  })

  const span = daysIn(range)
  // Below three weeks there is nothing for a monthly bucket to compare; beyond
  // ten a weekly one stops being readable. Outside those bounds the toggle is
  // not a choice, so it is not offered.
  const canWeek = span <= 120
  const canMonth = span >= 62
  const showToggle = canWeek && canMonth
  const showCustom = custom || activePreset === undefined

  const setRange = (patch: Partial<DateRange>) => {
    const next = { ...range, ...patch }
    if (Date.parse(next.from) > Date.parse(next.to)) return
    onChange(next)
  }

  return (
    <>
      <div className="inline-flex">
        {PRESETS.map((p, i) => (
          <button
            key={p}
            type="button"
            className={segmentInGroup(!custom && activePreset === p, i)}
            onClick={() => {
              setCustom(false)
              onChange(rangeForDays(p))
            }}
          >
            {t(`range.${p}`)}
          </button>
        ))}
        <button
          type="button"
          className={segmentInGroup(showCustom, PRESETS.length)}
          onClick={() => setCustom((v) => !v)}
        >
          {t('range.custom')}
        </button>
      </div>

      {showToggle && (
        <div className="flex items-center gap-2">
          {/* Two segmented groups sharing a row need something between them, or
              the last preset and the first granularity read as one control with
              a stray word in the middle. */}
          <span className="hidden sm:block h-4 w-px bg-rule shrink-0" aria-hidden />
          <span className="font-sans text-[11px] text-ink-faint whitespace-nowrap">
            {t('range.groupBy')}
          </span>
          <div className="inline-flex">
            {(['week', 'month'] as const).map((g, i) => (
              <button
                key={g}
                type="button"
                className={segmentInGroup(granularity === g, i)}
                onClick={() => onGranularityChange(g)}
              >
                {t(`range.${g}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Wraps onto its own line inside the toolbar rather than displacing the
          controls beside it, so opening the picker does not reflow the row. */}
      {showCustom && (
        <div className="flex flex-wrap items-center gap-2 basis-full sm:basis-auto">
          <label className="flex items-center gap-1.5 font-sans text-[11px] text-ink-faint">
            {t('range.from')}
            <input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(e) => setRange({ from: e.target.value })}
              className={cn(inputClass, 'w-[9.5rem] py-1 text-[12px]')}
            />
          </label>
          <label className="flex items-center gap-1.5 font-sans text-[11px] text-ink-faint">
            {t('range.to')}
            <input
              type="date"
              value={range.to}
              min={range.from}
              max={iso(new Date())}
              onChange={(e) => setRange({ to: e.target.value })}
              className={cn(inputClass, 'w-[9.5rem] py-1 text-[12px]')}
            />
          </label>
        </div>
      )}
    </>
  )
}
