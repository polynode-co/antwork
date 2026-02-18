'use client'

import React, { useState } from 'react'
import { Calendar, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { useTranslations, useLocale } from 'next-intl'
import { cn } from '@/lib/utils'

interface DateTimePickerProps {
  date: string
  time: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  mode?: 'compose' | 'review'
}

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

  const handleAmPmToggle = () => {
    setIsPM(prev => !prev)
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

  const CLOCK_SIZE = 240
  const CENTER = CLOCK_SIZE / 2
  const NUMBER_RADIUS = 90
  const DOT_RADIUS = 108
  const HAND_LENGTH = NUMBER_RADIUS

  return (
    <div className="w-[280px]">
      {/* Header: digital time + AM/PM */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <div className="flex items-baseline gap-0.5">
          <button
            onClick={() => setView('hours')}
            className={cn(
              "text-4xl font-mono font-semibold tracking-tight transition-colors",
              view === 'hours'
                ? "text-palette-dark dark:text-palette-orange"
                : "text-gray-400 dark:text-palette-cream/40"
            )}
          >
            {selectedHour.toString().padStart(2, '0')}
          </button>
          <span className="text-4xl font-mono font-semibold text-gray-400 dark:text-palette-cream/40">:</span>
          <button
            onClick={() => setView('minutes')}
            className={cn(
              "text-4xl font-mono font-semibold tracking-tight transition-colors",
              view === 'minutes'
                ? "text-palette-dark dark:text-palette-orange"
                : "text-gray-400 dark:text-palette-cream/40"
            )}
          >
            {selectedMinute.toString().padStart(2, '0')}
          </button>
        </div>
        <button
          onClick={handleAmPmToggle}
          className="px-2.5 py-1 rounded-md text-sm font-bold bg-palette-dark dark:bg-palette-orange text-white transition-colors"
        >
          {isPM ? 'PM' : 'AM'}
        </button>
      </div>

      {/* Underline indicator for active segment */}
      <div className="flex px-5 mb-3">
        <div className="flex items-baseline gap-0.5">
          <div className={cn("w-[52px] h-0.5 rounded-full transition-colors", view === 'hours' ? "bg-palette-dark dark:bg-palette-orange" : "bg-transparent")} />
          <div className="w-[12px]" />
          <div className={cn("w-[52px] h-0.5 rounded-full transition-colors", view === 'minutes' ? "bg-palette-dark dark:bg-palette-orange" : "bg-transparent")} />
        </div>
      </div>

      {/* Clock face */}
      <div className="flex justify-center pb-2">
        <svg width={CLOCK_SIZE} height={CLOCK_SIZE} className="select-none">
          {/* Background circle */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={CENTER - 4}
            className="fill-gray-100 dark:fill-white/5 stroke-gray-200 dark:stroke-white/10"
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
                r={isMajor ? 2 : 1}
                className={isMajor ? "fill-gray-400 dark:fill-palette-cream/30" : "fill-gray-300 dark:fill-palette-cream/15"}
              />
            )
          })}

          {/* Clock hand line */}
          {(() => {
            const angle = (handAngle - 90) * (Math.PI / 180)
            const tipX = CENTER + Math.cos(angle) * HAND_LENGTH
            const tipY = CENTER + Math.sin(angle) * HAND_LENGTH
            return (
              <>
                <line
                  x1={CENTER}
                  y1={CENTER}
                  x2={tipX}
                  y2={tipY}
                  className="stroke-palette-dark dark:stroke-palette-orange"
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                {/* Tip circle */}
                <circle
                  cx={tipX}
                  cy={tipY}
                  r={18}
                  className="fill-palette-dark/15 dark:fill-palette-orange/20"
                />
              </>
            )
          })()}

          {/* Center dot */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={4}
            className="fill-palette-dark dark:fill-palette-orange"
          />

          {/* Number labels */}
          {view === 'hours'
            ? hours.map((h, index) => {
                const angle = (index * 30 - 90) * (Math.PI / 180)
                const x = CENTER + Math.cos(angle) * NUMBER_RADIUS
                const y = CENTER + Math.sin(angle) * NUMBER_RADIUS
                const isSelected = selectedHour === h
                return (
                  <g key={h} onClick={() => handleHourClick(h)} className="cursor-pointer">
                    <circle
                      cx={x}
                      cy={y}
                      r={18}
                      className={cn(
                        "transition-colors",
                        isSelected
                          ? "fill-palette-dark dark:fill-palette-orange"
                          : "fill-transparent hover:fill-gray-200 dark:hover:fill-white/10"
                      )}
                    />
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={cn(
                        "text-sm font-medium pointer-events-none select-none",
                        isSelected
                          ? "fill-white"
                          : "fill-gray-700 dark:fill-palette-cream/70"
                      )}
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
                    <circle
                      cx={x}
                      cy={y}
                      r={18}
                      className={cn(
                        "transition-colors",
                        isSelected
                          ? "fill-palette-dark dark:fill-palette-orange"
                          : "fill-transparent hover:fill-gray-200 dark:hover:fill-white/10"
                      )}
                    />
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={cn(
                        "text-sm font-medium pointer-events-none select-none",
                        isSelected
                          ? "fill-white"
                          : "fill-gray-700 dark:fill-palette-cream/70"
                      )}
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
      <div className="flex items-center justify-between px-5 pb-4 pt-1">
        <button
          onClick={handleReset}
          className="text-sm font-medium text-gray-500 dark:text-palette-cream/60 hover:text-gray-700 dark:hover:text-palette-cream transition-colors px-3 py-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-white/5"
        >
          Reset
        </button>
        <button
          onClick={handleOk}
          className="text-sm font-bold text-white bg-palette-dark dark:bg-palette-orange px-5 py-1.5 rounded-md hover:opacity-90 transition-opacity"
        >
          OK
        </button>
      </div>
    </div>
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
}: DateTimePickerProps) {
  const t = useTranslations('common')
  const locale = useLocale()
  const [timePopoverOpen, setTimePopoverOpen] = useState(false)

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

  const formatDisplayTime = (timeStr: string) => {
    if (!timeStr) return t('selectTime')
    return new Date(`2000-01-01T${timeStr}`).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    })
  }

  return (
    <div className="flex items-center gap-2 w-full">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="flex items-center gap-2 text-sm font-semibold rounded-lg px-4 py-2 h-auto border-2 bg-white dark:bg-palette-dark text-gray-700 dark:text-palette-cream border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark/80 flex-1 min-w-0"
          >
            <Calendar className="h-4 w-4 text-gray-700 dark:text-palette-cream flex-shrink-0" />
            <span className="truncate">
              {date ? new Date(date + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              }) : t('selectDate')}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10" align="start">
          <CalendarComponent
            mode="single"
            selected={date ? new Date(date + 'T00:00:00') : undefined}
            onSelect={handleDateSelect}
            locale={locale as 'en' | 'es'}
            disabled={(date) => {
              const today = new Date()
              today.setHours(0, 0, 0, 0)
              const compareDate = new Date(date)
              compareDate.setHours(0, 0, 0, 0)
              // Maximum 30 days from today
              const maxDate = new Date()
              maxDate.setHours(0, 0, 0, 0)
              maxDate.setDate(maxDate.getDate() + 30)
              return compareDate < today || compareDate > maxDate
            }}
            initialFocus
            className="rounded-md border-0 bg-white dark:bg-palette-dark"
          />
        </PopoverContent>
      </Popover>

      <Popover open={timePopoverOpen} onOpenChange={setTimePopoverOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="flex items-center gap-2 text-sm font-semibold rounded-lg px-4 py-2 h-auto border-2 bg-white dark:bg-palette-dark text-gray-700 dark:text-palette-cream border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark/80 flex-1 min-w-0"
          >
            <Clock className="h-4 w-4 text-gray-700 dark:text-palette-cream flex-shrink-0" />
            <span className="truncate">{formatDisplayTime(time)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0 bg-white dark:bg-[#2a2a2a] border border-gray-200 dark:border-palette-cream/10" align="start">
          <ClockTimePicker
            value={time}
            onChange={handleTimeSelect}
            onClose={() => setTimePopoverOpen(false)}
            locale={locale}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
