'use client'

import * as React from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { CalendarRange, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Calendar } from '@/components/ui/calendar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/**
 * What window the page reports on.
 *
 * One dropdown, not a segmented row of presets. The toolbar carries three
 * controls and they have to read as three, which a five-button group beside two
 * dropdowns does not.
 *
 * The range is two dates rather than a day count, so a bookmarked or shared URL
 * keeps meaning the same thing tomorrow. `custom` exists because "how did the
 * launch fortnight go" is a question about specific dates and no preset ever
 * lands on it.
 */

export interface DateRange {
  from: string // YYYY-MM-DD
  to: string // YYYY-MM-DD
}

const PRESETS = [7, 14, 30, 90, 365] as const

export function rangeForDays(days: number): DateRange {
  const to = new Date()
  const from = new Date(to)
  from.setDate(from.getDate() - (days - 1))
  return { from: iso(from), to: iso(to) }
}

/**
 * The calendar day as the READER sees it, not as UTC sees it.
 *
 * `toISOString().slice(0,10)` was here before and is wrong east of Greenwich:
 * in Madrid, between midnight and 02:00 local it returns yesterday, so "last 7
 * days" silently became last 8 and the `to` bound excluded today. Building the
 * string from the local parts keeps the picker, the label and the query talking
 * about the same day.
 */
function iso(d: Date): string {
  const month = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

/** `YYYY-MM-DD` back to a local midnight Date, for the calendar's selection. */
function fromIso(value: string): Date {
  return new Date(`${value}T00:00:00`)
}

function daysIn(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / 864e5) + 1
}

/** The trigger for the custom-range menu. */
const toolbarTriggerClass = cn(
  'inline-flex cursor-pointer items-center gap-2 px-3 py-[9px] rounded-[4px]',
  'bg-paper border-[1.5px] border-[#D8D3C9] hover:border-ink transition-colors',
  'font-sans text-[13px] text-ink-soft max-w-[15rem]',
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
)

/** The windows the segmented control shows outright; the rest sit behind "More". */
const QUICK = [7, 30, 90] as const

const segmentLabelClass = 'h-7 cursor-pointer rounded-[4px] px-2.5 font-mono text-[11.5px] transition-colors'

/** One segment of the ruled group: tinted and ink when it is the current window. */
function segmentClass(active: boolean, className?: string) {
  return cn(segmentLabelClass, active ? 'bg-band font-medium text-ink' : 'text-ink-soft hover:text-ink', className)
}

/**
 * The range as a connected control: the three common windows as segments, and
 * the full picker (every preset plus a custom calendar range) as the last one.
 * One control with a current position, as the design draws it, without losing
 * the windows the dropdown always offered.
 */
export function RangeSegments({
  range,
  onChange,
}: {
  range: DateRange
  onChange: (range: DateRange) => void
}) {
  const t = useTranslations('analytics')
  const span = daysIn(range)

  return (
    <div role="group" aria-label={t('range.label')} className="inline-flex h-8 items-center gap-0.5 rounded-[6px] border border-rule bg-white px-0.5">
      {QUICK.map((days) => (
        <button
          key={days}
          type="button"
          aria-pressed={span === days}
          aria-label={t('range.lastDays', { days })}
          onClick={() => onChange(rangeForDays(days))}
          className={segmentClass(span === days)}
        >
          {t('range.short', { days })}
        </button>
      ))}
      <RangePicker range={range} onChange={onChange} segmentIndex={QUICK.length} />
    </div>
  )
}

export function RangePicker({
  range,
  onChange,
  segmentIndex,
}: {
  range: DateRange
  onChange: (range: DateRange) => void
  /** Draws the trigger as the last segment of `RangeSegments`. */
  segmentIndex?: number
}) {
  const t = useTranslations('analytics')
  const locale = useLocale()
  const [custom, setCustom] = React.useState(false)

  const span = daysIn(range)
  const activePreset = PRESETS.find((days) => days === span)
  const label = activePreset ? t('range.lastDays', { days: activePreset }) : t('range.custom')
  // As a segment the trigger is "More" while a quick window is current, and
  // names the window otherwise, so the control always says what is showing.
  const asSegment = segmentIndex !== undefined
  const inQuick = QUICK.some((days) => days === span)

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        // Reopening should offer the presets again rather than reopening on the
        // custom form somebody used once a week ago.
        if (!open) setCustom(false)
      }}
    >
      <DropdownMenuTrigger asChild>
        {asSegment ? (
          <button
            type="button"
            className={segmentClass(!inQuick, 'inline-flex max-w-[12rem] items-center gap-1.5')}
          >
            <span className="truncate">{inQuick ? t('range.more') : label}</span>
            <ChevronDown size={12} className="shrink-0" />
          </button>
        ) : (
          <button type="button" className={toolbarTriggerClass}>
            <CalendarRange size={13} className="shrink-0 text-[#8C857D]" />
            <span className="truncate">{label}</span>
            <ChevronDown size={12} className="shrink-0 text-[#8C857D]" />
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-[13rem] p-1">
        {PRESETS.map((days) => {
          const selected = activePreset === days
          return (
            <button
              key={days}
              type="button"
              onClick={() => {
                setCustom(false)
                onChange(rangeForDays(days))
              }}
              className={cn(
'cursor-pointer',
                'w-full text-left px-2.5 py-2 rounded-[3px] font-sans text-[13px] transition-colors',
                selected ? 'bg-flame-tint font-semibold text-ink' : 'text-ink-soft hover:bg-band'
              )}
            >
              {t('range.lastDays', { days })}
            </button>
          )
        })}

        <button
          type="button"
          onClick={() => setCustom((v) => !v)}
          className={cn(
'cursor-pointer',
            'w-full text-left px-2.5 py-2 rounded-[3px] font-sans text-[13px] transition-colors',
            !activePreset ? 'bg-flame-tint font-semibold text-ink' : 'text-ink-soft hover:bg-band'
          )}
        >
          {t('range.custom')}
        </button>

        {(custom || !activePreset) && (
          <div
            className="border-t border-rule mt-1 pt-2"
            // The menu closes on any click inside it otherwise, which makes the
            // second date impossible to pick.
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {/* The same grid the compose date picker uses, in range mode, rather
                than two `input[type=date]`. Those rendered as three different
                controls across browsers, none of them this product's calendar,
                and picking a fortnight meant opening two native pickers and
                keeping the order straight yourself. */}
            <Calendar
              mode="range"
              selected={{ from: fromIso(range.from), to: fromIso(range.to) }}
              // Open on the month the range starts in, not on today — the same
              // reason the compose picker passes `defaultMonth`.
              defaultMonth={fromIso(range.from)}
              onSelect={(next) => {
                // Mid-drag react-day-picker reports `to` as undefined. Holding
                // the existing `to` would render a range the user did not pick,
                // so the day they clicked stands as both ends until they pick
                // the other one.
                if (!next?.from) return
                onChange({ from: iso(next.from), to: iso(next.to ?? next.from) })
              }}
              locale={locale === 'es' ? 'es' : 'en'}
              // No future days: there is nothing to report on, and a range
              // ending tomorrow reads as a bug in the numbers.
              disabled={{ after: new Date() }}
              autoFocus
            />
            <div className="flex items-center justify-between gap-2 border-t border-rule px-2.5 py-2 font-sans text-[11px] tabular-nums text-ink-faint">
              <span>
                {t('range.from')} {range.from}
              </span>
              <span>
                {t('range.to')} {range.to}
              </span>
            </div>
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
