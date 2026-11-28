'use client'

import React, { useState } from 'react'
import { Calendar, Clock } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { useTranslations, useLocale } from 'next-intl'
import { cn } from '@/lib/utils'
import { Link } from '@/i18n/routing'
import { useBillingHref } from '@/hooks/use-billing-href'
import { useScheduleAheadDays } from '@/hooks/use-schedule-ahead-days'
import { isPickableDay } from '@/lib/posts/schedule-window'

interface DateTimePickerProps {
  date: string
  time: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  mode?: 'compose' | 'review'
  /**
   * Non-zero opens the date popover once (the compose page's `?focus=schedule`
   * deep link). `onOpened` tells the owner to clear it, so a picker that
   * remounts later does not open itself again.
   */
  openSignal?: number
  onOpened?: () => void
}

/** The two fields sit under the "When to publish" segmented control and have
 *  to read as its siblings: same ink edge, same 4px corner, same 2px lift. */
const triggerClass =
  'flex-1 min-w-0 inline-flex items-center gap-2 px-3 py-[10px] rounded-[4px] ' +
  'border-[1.5px] border-ink bg-paper text-ink shadow-[0_2px_0_0_theme(colors.lift)] ' +
  'font-sans text-[13px] font-semibold text-left transition-colors hover:bg-band ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40 ' +
  'data-[state=open]:bg-flame-tint'

const eyebrowClass =
  'font-sans text-[12.5px] font-semibold text-ink-soft'

/** Shared popover surface: the dialog treatment, scaled down to a popover. */
const popoverSurfaceClass =
  'w-auto p-0 gap-0 overflow-hidden bg-paper text-ink rounded-[4px] ' +
  'border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)]'

// Clock-style time picker component with 12-hour format and AM/PM toggle
export function ClockTimePicker({
  value,
  onChange,
  onClose,
}: {
  value: string
  onChange: (time: string) => void
  onClose?: () => void
  locale?: string
}) {
  const t = useTranslations('common')
  const [hour24, minute] = value ? value.split(':').map(Number) : [12, 0]
  const initialHour = hour24 % 12 || 12
  const initialMinute = minute
  const initialPM = hour24 >= 12

  const [selectedHour, setSelectedHour] = useState(initialHour)
  const [selectedMinute, setSelectedMinute] = useState(initialMinute)
  const [isPM, setIsPM] = useState(initialPM)
  const [view, setView] = useState<'hours' | 'minutes'>('hours')

  const hours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  const minutes = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]

  const get24Hour = (hour12: number, pm: boolean) => {
    if (hour12 === 12) return pm ? 12 : 0
    return pm ? hour12 + 12 : hour12
  }

  const handleHourClick = (h: number) => {
    setSelectedHour(h)
    setView('minutes')
  }

  const handleMinuteClick = (m: number) => {
    setSelectedMinute(m)
  }

  const handleReset = () => {
    setSelectedHour(initialHour)
    setSelectedMinute(initialMinute)
    setIsPM(initialPM)
    setView('hours')
  }

  const handleOk = () => {
    const h24 = get24Hour(selectedHour, isPM)
    const timeStr = `${h24.toString().padStart(2, '0')}:${selectedMinute.toString().padStart(2, '0')}`
    onChange(timeStr)
    onClose?.()
  }

  // Calculate hand angle
  const handAngle = view === 'hours'
    ? (selectedHour % 12) * 30
    : selectedMinute * 6

  const CLOCK_SIZE = 232
  const CENTER = CLOCK_SIZE / 2
  const NUMBER_RADIUS = 86
  const DOT_RADIUS = 104
  const HAND_LENGTH = NUMBER_RADIUS

  // Palette literals, for SVG fills and strokes only — Tailwind never sees
  // these attributes, so they mirror the tokens in src/lib/colors.ts.
  const FACE = '#FAF7F1'
  const RULE = '#E5E2DC'
  const TICK_MAJOR = '#8C857D'
  const TICK_MINOR = '#D8D3C9'
  const FLAME = '#FF6D1F'
  const INK = '#1A1A1A'

  const segmentClass = (active: boolean) =>
    cn(
      'font-mono text-[28px] font-semibold tabular-nums leading-none transition-colors',
      'border-b-2 pb-1 px-0.5',
      active ? 'text-flame border-flame' : 'text-ink border-transparent hover:border-rule'
    )

  return (
    <div className="w-[264px] bg-paper">
      {/* Readout. Mono and tabular so the digits don't jump between values. */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 bg-band border-b border-rule">
        <div className="flex items-end gap-1">
          <button
            type="button"
            onClick={() => setView('hours')}
            className={segmentClass(view === 'hours')}
          >
            {selectedHour.toString().padStart(2, '0')}
          </button>
          <span className="font-mono text-[28px] font-semibold leading-none text-ink-muted pb-1">:</span>
          <button
            type="button"
            onClick={() => setView('minutes')}
            className={segmentClass(view === 'minutes')}
          >
            {selectedMinute.toString().padStart(2, '0')}
          </button>
        </div>

        {/* AM/PM as the same segmented control the compose sidebar uses for
            "When to publish", rather than a single button that toggles. */}
        <div className="flex flex-col rounded-[4px] border-[1.5px] border-ink overflow-hidden shrink-0">
          {([false, true] as const).map((pm, i) => (
            <button
              key={pm ? 'pm' : 'am'}
              type="button"
              onClick={() => setIsPM(pm)}
              aria-pressed={isPM === pm}
              className={cn(
                'px-2 py-[3px] transition-colors',
                eyebrowClass,
                i === 0 && 'border-b-[1.5px] border-ink',
                isPM === pm ? 'bg-flame text-ink' : 'bg-paper text-ink-muted hover:bg-band'
              )}
            >
              {pm ? 'PM' : 'AM'}
            </button>
          ))}
        </div>
      </div>

      {/* Clock face */}
      <div className="flex justify-center py-3">
        <svg width={CLOCK_SIZE} height={CLOCK_SIZE} className="select-none">
          {/* Background circle */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={CENTER - 4}
            fill={FACE}
            stroke={RULE}
            strokeWidth={1}
          />

          {/* Decorative dot markers around perimeter */}
          {Array.from({ length: 60 }).map((_, i) => {
            const angle = (i * 6 - 90) * (Math.PI / 180)
            const isMajor = i % 5 === 0
            const r = DOT_RADIUS
            const cx = CENTER + Math.cos(angle) * r
            const cy = CENTER + Math.sin(angle) * r
            return (
              <circle
                key={`dot-${i}`}
                cx={cx}
                cy={cy}
                r={isMajor ? 1.5 : 1}
                fill={isMajor ? TICK_MAJOR : TICK_MINOR}
              />
            )
          })}

          {/* Clock hand line */}
          {(() => {
            const angle = (handAngle - 90) * (Math.PI / 180)
            const tipX = CENTER + Math.cos(angle) * HAND_LENGTH
            const tipY = CENTER + Math.sin(angle) * HAND_LENGTH
            return (
              <line
                x1={CENTER}
                y1={CENTER}
                x2={tipX}
                y2={tipY}
                stroke={FLAME}
                strokeWidth={1.5}
              />
            )
          })()}

          {/* Center dot */}
          <circle cx={CENTER} cy={CENTER} r={3} fill={FLAME} />

          {/* Number labels */}
          {view === 'hours'
            ? hours.map((h, index) => {
                const angle = (index * 30 - 90) * (Math.PI / 180)
                const x = CENTER + Math.cos(angle) * NUMBER_RADIUS
                const y = CENTER + Math.sin(angle) * NUMBER_RADIUS
                const isSelected = selectedHour === h
                return (
                  <g key={h} onClick={() => handleHourClick(h)} className="cursor-pointer">
                    <rect
                      x={x - 15}
                      y={y - 15}
                      width={30}
                      height={30}
                      rx={3}
                      fill={isSelected ? FLAME : 'transparent'}
                      stroke={isSelected ? INK : 'transparent'}
                      strokeWidth={1.5}
                      className={cn(!isSelected && 'hover:fill-[#F0ECE3]')}
                    />
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="font-mono text-[12px] font-semibold tabular-nums pointer-events-none select-none"
                      fill={isSelected ? '#FFFFFF' : INK}
                    >
                      {h}
                    </text>
                  </g>
                )
              })
            : minutes.map((m) => {
                const angle = (m * 6 - 90) * (Math.PI / 180)
                const x = CENTER + Math.cos(angle) * NUMBER_RADIUS
                const y = CENTER + Math.sin(angle) * NUMBER_RADIUS
                const isSelected = selectedMinute === m
                return (
                  <g key={m} onClick={() => handleMinuteClick(m)} className="cursor-pointer">
                    <rect
                      x={x - 15}
                      y={y - 15}
                      width={30}
                      height={30}
                      rx={3}
                      fill={isSelected ? FLAME : 'transparent'}
                      stroke={isSelected ? INK : 'transparent'}
                      strokeWidth={1.5}
                      className={cn(!isSelected && 'hover:fill-[#F0ECE3]')}
                    />
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="font-mono text-[12px] font-semibold tabular-nums pointer-events-none select-none"
                      fill={isSelected ? '#FFFFFF' : INK}
                    >
                      {m.toString().padStart(2, '0')}
                    </text>
                  </g>
                )
              })
          }
        </svg>
      </div>

      {/* Bottom buttons */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-rule">
        <button
          type="button"
          onClick={handleReset}
          className={cn(
            eyebrowClass,
            'px-1 py-1 text-ink-muted hover:text-ink transition-colors',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
          )}
        >
          {t('reset')}
        </button>
        <button
          type="button"
          onClick={handleOk}
          className={raisedButtonClass('primary', 'sm')}
        >
          {t('apply')}
        </button>
      </div>
    </div>
  )
}

/**
 * The time half of `DateTimePicker` on its own: an ink-edged trigger that opens
 * the clock. `value` is 24h "HH:MM".
 */
export function TimeField({ value, onChange, className }: { value: string; onChange: (time: string) => void; className?: string }) {
  const t = useTranslations('common')
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const display = value
    ? new Date(`2000-01-01T${value}`).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : t('selectTime')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(triggerClass, className)}>
        <Clock className="h-[14px] w-[14px] text-[#8C857D] flex-shrink-0" />
        <span className="truncate tabular-nums">{display}</span>
      </PopoverTrigger>
      <PopoverContent className={popoverSurfaceClass} align="start">
        <div className="h-[2px] w-full bg-flame" />
        <ClockTimePicker value={value} onChange={onChange} onClose={() => setOpen(false)} locale={locale} />
      </PopoverContent>
    </Popover>
  )
}

export function DateTimePicker({
  date,
  time,
  onDateChange,
  onTimeChange,
  onDateTimeUpdate,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  mode: _mode = 'review',
  openSignal,
  onOpened,
}: DateTimePickerProps) {
  const t = useTranslations('common')
  const locale = useLocale()
  const [dateOpen, setDateOpen] = useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  // The plan's window: Free stops at 30 days, a paid plan (or a plan this
  // browser cannot read) offers any day and the server checks the time.
  const aheadDays = useScheduleAheadDays()
  const billingLink = useBillingHref()

  React.useEffect(() => {
    if (!openSignal) return
    triggerRef.current?.scrollIntoView({ block: 'nearest' })
    setDateOpen(true)
    onOpened?.()
  }, [openSignal]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleDateSelect = (selectedDate: Date | undefined) => {
    if (selectedDate) {
      const year = selectedDate.getFullYear()
      const month = String(selectedDate.getMonth() + 1).padStart(2, '0')
      const day = String(selectedDate.getDate()).padStart(2, '0')
      const dateStr = `${year}-${month}-${day}`
      onDateChange(dateStr)

      if (onDateTimeUpdate) {
        onDateTimeUpdate(dateStr, time)
      }
    }
  }

  const handleTimeSelect = (value: string) => {
    onTimeChange(value)

    if (onDateTimeUpdate && date) {
      onDateTimeUpdate(date, value)
    }
  }

  return (
    <div className="flex items-center gap-2 w-full">
      <Popover open={dateOpen} onOpenChange={setDateOpen}>
        <PopoverTrigger ref={triggerRef} className={triggerClass}>
          <Calendar className="h-[14px] w-[14px] text-[#8C857D] flex-shrink-0" />
          <span className="truncate">
            {date ? new Date(date + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric'
            }) : t('selectDate')}
          </span>
        </PopoverTrigger>
        <PopoverContent className={popoverSurfaceClass} align="start">
          <div className="h-[2px] w-full bg-flame" />
          <CalendarComponent
            mode="single"
            selected={date ? new Date(date + 'T00:00:00') : undefined}
            // Without this the grid opens on the current month even when the
            // selection is in the next one, so reopening the picker hid the
            // date it was showing in the trigger.
            defaultMonth={date ? new Date(date + 'T00:00:00') : undefined}
            onSelect={handleDateSelect}
            locale={locale as 'en' | 'es'}
            disabled={(day) => !isPickableDay(day, aheadDays)}
            autoFocus
          />
          {aheadDays !== null && (
            <p className="max-w-[17rem] px-3 pb-3 font-sans text-[12px] leading-[1.45] text-ink-soft">
              {t('scheduleAheadLimit', { days: aheadDays })}{' '}
              <Link
                href={billingLink({ plan: 'builder', reason: 'schedule_ahead' })}
                className="font-medium text-ink underline underline-offset-2"
              >
                {t('scheduleAheadUpgrade')}
              </Link>
            </p>
          )}
        </PopoverContent>
      </Popover>

      <TimeField value={time} onChange={handleTimeSelect} />
    </div>
  )
}
