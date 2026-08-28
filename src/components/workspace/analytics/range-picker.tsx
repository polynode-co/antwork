'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { CalendarRange, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { inputClass } from '@/components/ui/app-surface'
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

function iso(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function daysIn(range: DateRange): number {
  return Math.round((Date.parse(range.to) - Date.parse(range.from)) / 864e5) + 1
}

/** Shared with the account filter, so the two triggers cannot drift apart. */
export const toolbarTriggerClass = cn(
  'inline-flex items-center gap-2 px-3 py-[9px] rounded-[4px]',
  'bg-paper border-[1.5px] border-[#D8D3C9] hover:border-ink transition-colors',
  'font-sans text-[13px] text-ink-soft max-w-[15rem]',
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
)

export function RangePicker({
  range,
  onChange,
}: {
  range: DateRange
  onChange: (range: DateRange) => void
}) {
  const t = useTranslations('analytics')
  const [custom, setCustom] = React.useState(false)

  const span = daysIn(range)
  const activePreset = PRESETS.find((days) => days === span)
  const label = activePreset ? t('range.lastDays', { days: activePreset }) : t('range.custom')

  const setRange = (patch: Partial<DateRange>) => {
    const next = { ...range, ...patch }
    if (Date.parse(next.from) > Date.parse(next.to)) return
    onChange(next)
  }

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        // Reopening should offer the presets again rather than reopening on the
        // custom form somebody used once a week ago.
        if (!open) setCustom(false)
      }}
    >
      <DropdownMenuTrigger asChild>
        <button type="button" className={toolbarTriggerClass}>
          <CalendarRange size={13} className="shrink-0 text-[#8C857D]" />
          <span className="truncate">{label}</span>
          <ChevronDown size={12} className="shrink-0 text-[#8C857D]" />
        </button>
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
            'w-full text-left px-2.5 py-2 rounded-[3px] font-sans text-[13px] transition-colors',
            !activePreset ? 'bg-flame-tint font-semibold text-ink' : 'text-ink-soft hover:bg-band'
          )}
        >
          {t('range.custom')}
        </button>

        {(custom || !activePreset) && (
          <div
            className="flex flex-col gap-2 border-t border-rule mt-1 pt-2 px-1 pb-1"
            // The menu closes on any click inside it otherwise, which makes the
            // second date impossible to pick.
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <label className="flex items-center justify-between gap-2 font-sans text-[11px] text-ink-faint">
              {t('range.from')}
              <input
                type="date"
                value={range.from}
                max={range.to}
                onChange={(e) => setRange({ from: e.target.value })}
                className={cn(inputClass, 'w-[9.5rem] py-1 text-[12px]')}
              />
            </label>
            <label className="flex items-center justify-between gap-2 font-sans text-[11px] text-ink-faint">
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
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
