'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { SuggestedTime } from '@/lib/compose/suggested-times'
import { cn } from '@/lib/utils'

/**
 * The desktop rail's half of the phone schedule sheet's "Suggested times":
 * the same `suggestedTimes()` reading and the same copy, laid out as one row
 * of chips under the date and time fields, because the rail's foot is pinned
 * and three full-width rows would take the preview's height.
 *
 * The line under the row says why the chosen chip (or, before one is chosen,
 * the best one) is suggested.
 */
/** Why a time is suggested, in one line: shared by the chips and the phone sheet. */
export function suggestionReason(s: SuggestedTime, t: (key: string, values?: Record<string, string>) => string): string {
  const lift = s.lift ? s.lift.toFixed(1) : null
  if (s.basis === 'yours') return lift ? t('yourBest', { lift }) : t('yourGood')
  if (s.basis === 'antwork') return lift ? t('antworkBest', { lift }) : t('antworkTime')
  return t('commonTime')
}

export function SuggestedTimeChips({
  suggestions,
  selectedTime,
  onPick,
}: {
  suggestions: SuggestedTime[]
  selectedTime?: string
  onPick: (time: string) => void
}) {
  const t = useTranslations('compose.mobile')
  const locale = useLocale()
  const selected = suggestions.find((s) => s.time === selectedTime)
  const explained = selected ?? suggestions[0]
  const format = (time: string) =>
    new Date(`2000-01-01T${time}`).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })

  return (
    <div className="flex flex-col gap-2 w-full min-w-0" data-suggested-times>
      <span className="font-mono text-[10px] font-semibold tracking-[1.3px] uppercase text-[#8C857D]">
        {t('suggested')}
      </span>
      <div className="flex items-stretch gap-1.5 w-full">
        {suggestions.map((s) => {
          const on = s === selected
          return (
            <button
              key={s.time}
              type="button"
              onClick={() => onPick(s.time)}
              aria-pressed={on}
              title={suggestionReason(s, t)}
              className={cn(
                'flex-1 min-w-0 flex items-center justify-center gap-1.5 px-2 py-[7px] rounded-[4px] font-sans text-[12.5px] font-semibold tabular-nums transition-colors',
                on
                  ? 'bg-flame-tint border-[1.5px] border-ink text-ink'
                  : 'bg-paper border border-[#D8D3C9] text-ink-soft hover:bg-band hover:text-ink'
              )}
            >
              {s.basis === 'yours' && <span className="w-1.5 h-1.5 rounded-full bg-flame shrink-0" aria-hidden />}
              <span className="truncate">{format(s.time)}</span>
            </button>
          )
        })}
      </div>
      {explained && (
        <p className="font-sans text-[11.5px] leading-[1.4] text-ink-muted">
          {suggestionReason(explained, t)}
        </p>
      )}
    </div>
  )
}
