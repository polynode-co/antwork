'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Sparkles } from 'lucide-react'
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
  action,
}: {
  suggestions: SuggestedTime[]
  selectedTime?: string
  onPick: (time: string) => void
  /** Opposite the label: "Next posting slot". */
  action?: React.ReactNode
}) {
  const t = useTranslations('compose.mobile')
  const selected = suggestions.find((s) => s.time === selectedTime)
  const explained = selected ?? suggestions[0]

  return (
    <div className="flex flex-col gap-2 w-full min-w-0" data-suggested-times>
      <div className="flex items-center justify-between gap-3">
        <span className="font-sans text-[12.5px] text-ink-muted">{t('suggested')}</span>
        {action}
      </div>
      <div className="flex flex-wrap items-stretch gap-1.5 w-full">
        {suggestions.map((s, i) => {
          const on = s === selected
          return (
            <button
              key={s.time}
              type="button"
              onClick={() => onPick(s.time)}
              aria-pressed={on}
              title={suggestionReason(s, t)}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] border font-mono text-[12px] tabular-nums transition-colors',
                on
                  ? 'border-ink bg-white text-ink'
                  : 'border-rule bg-white text-ink-soft hover:border-rule-strong hover:text-ink'
              )}
            >
              {i === 0 && s.basis !== 'common' && <Sparkles className="w-3 h-3 text-flame shrink-0" aria-hidden />}
              {s.time}
            </button>
          )
        })}
      </div>
      {explained && (
        <p className="font-sans text-[12.5px] leading-[1.4] text-ink-muted">
          {suggestionReason(explained, t)}
        </p>
      )}
    </div>
  )
}

/** "Europe/Madrid · in 2 days": whose clock the time is on, and how far off it is. */
export function ScheduleDistance({ date, time }: { date: string; time: string }) {
  const locale = useLocale()
  const [now, setNow] = React.useState<number | null>(null)
  // After mount: the server cannot know the browser's zone or clock.
  React.useEffect(() => setNow(Date.now()), [date, time])
  if (now === null || !date) return null
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const at = new Date(`${date}T${time || '00:00'}:00`).getTime()
  const diffMin = Math.round((at - now) / 60_000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const distance =
    Math.abs(diffMin) < 60
      ? rtf.format(diffMin, 'minute')
      : Math.abs(diffMin) < 48 * 60
        ? rtf.format(Math.round(diffMin / 60), 'hour')
        : rtf.format(Math.round(diffMin / (24 * 60)), 'day')
  return (
    <p className="font-mono text-[11px] text-ink-muted">
      {tz} · {distance}
    </p>
  )
}
