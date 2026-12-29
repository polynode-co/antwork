'use client'

import React from 'react'
import { useLocale } from 'next-intl'
import { Calendar } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatZonedTime, fromZonedInput, toZonedInput } from '@/lib/youtube-uploads/zoned-time'

/**
 * One field for a day and a time in the workspace's zone. The browser's own
 * picker does the choosing; the text over it is the app's short form.
 */
export function ZonedTimeField({
  id,
  value,
  onChange,
  timeZone,
  label,
  placeholder,
  min,
  disabled,
  invalid,
}: {
  id?: string
  value: string | null
  onChange: (iso: string | null) => void
  timeZone: string
  label: string
  placeholder: string
  min?: string
  disabled?: boolean
  invalid?: boolean
}) {
  const locale = useLocale()
  const ref = React.useRef<HTMLInputElement>(null)
  const [focused, setFocused] = React.useState(false)
  const stored = toZonedInput(value, timeZone)
  const [draft, setDraft] = React.useState(stored)
  React.useEffect(() => setDraft(stored), [stored])

  return (
    <div
      className={cn(
        'relative flex h-10 w-full items-center rounded-[6px] border bg-white text-ink focus-within:border-ink',
        invalid ? 'border-flame' : 'border-rule-strong',
        disabled && 'opacity-50'
      )}
    >
      {!focused && (
        <span aria-hidden className={cn('pointer-events-none absolute left-3 font-sans text-[14px]', !value && 'text-ink-muted')}>
          {value ? formatZonedTime(value, timeZone, locale) : placeholder}
        </span>
      )}
      <input
        ref={ref}
        id={id}
        type="datetime-local"
        aria-label={label}
        value={draft}
        min={min ? toZonedInput(min, timeZone) : undefined}
        disabled={disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          setDraft(stored)
        }}
        onClick={() => ref.current?.showPicker?.()}
        onChange={(event) => {
          setDraft(event.target.value)
          const iso = fromZonedInput(event.target.value, timeZone)
          if (iso || !event.target.value) onChange(iso)
        }}
        className={cn(
          'h-full w-full min-w-0 cursor-pointer appearance-none rounded-[6px] bg-transparent px-3 pr-9 font-sans text-[14px] outline-none',
          '[&::-webkit-calendar-picker-indicator]:hidden',
          !focused && 'text-transparent [&::-webkit-datetime-edit]:text-transparent'
        )}
      />
      <Calendar aria-hidden className="pointer-events-none absolute right-3 h-4 w-4 text-ink-muted" strokeWidth={1.75} />
    </div>
  )
}
