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
  locale,
}: {
  value: string
  onChange: (time: string) => void
  locale: string
}) {
  const [hour24, minute] = value ? value.split(':').map(Number) : [12, 0]
  const [selectedHour, setSelectedHour] = useState(hour24 % 12 || 12)
  const [selectedMinute, setSelectedMinute] = useState(minute)
  const [isPM, setIsPM] = useState(hour24 >= 12)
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
    const hour24 = get24Hour(selectedHour, isPM)
    const timeStr = `${hour24.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
    onChange(timeStr)
  }

  const handleAmPmToggle = (pm: boolean) => {
    setIsPM(pm)
    const hour24 = get24Hour(selectedHour, pm)
    const timeStr = `${hour24.toString().padStart(2, '0')}:${selectedMinute.toString().padStart(2, '0')}`
    onChange(timeStr)
  }

  const formatDisplayTime = (hour12: number, m: number, pm: boolean) => {
    const hour24 = get24Hour(hour12, pm)
    const timeStr = `${hour24.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
    return new Date(`2000-01-01T${timeStr}`).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    })
  }

  return (
    <div className="p-4 w-[280px]">
      {/* Current time display */}
      <div className="text-center mb-4">
        <div className="text-3xl font-semibold text-gray-900 dark:text-palette-cream">
          {formatDisplayTime(selectedHour, selectedMinute, isPM)}
        </div>
        <div className="flex justify-center gap-2 mt-3">
          {/* Hour/Minute toggle */}
          <div className="flex gap-1">
            <button
              onClick={() => setView('hours')}
              className={cn(
                "text-sm font-medium px-3 py-1 rounded-md transition-colors",
                view === 'hours'
                  ? "bg-palette-dark dark:bg-palette-orange text-white"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-gray-100 dark:hover:bg-white/10"
              )}
            >
              Hour
            </button>
            <button
              onClick={() => setView('minutes')}
              className={cn(
                "text-sm font-medium px-3 py-1 rounded-md transition-colors",
                view === 'minutes'
                  ? "bg-palette-dark dark:bg-palette-orange text-white"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-gray-100 dark:hover:bg-white/10"
              )}
            >
              Min
            </button>
          </div>
          {/* AM/PM toggle */}
          <div className="flex gap-1 ml-2 border-l border-gray-200 dark:border-palette-cream/10 pl-2">
            <button
              onClick={() => handleAmPmToggle(false)}
              className={cn(
                "text-sm font-medium px-2 py-1 rounded-md transition-colors",
                !isPM
                  ? "bg-palette-dark dark:bg-palette-orange text-white"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-gray-100 dark:hover:bg-white/10"
              )}
            >
              AM
            </button>
            <button
              onClick={() => handleAmPmToggle(true)}
              className={cn(
                "text-sm font-medium px-2 py-1 rounded-md transition-colors",
                isPM
                  ? "bg-palette-dark dark:bg-palette-orange text-white"
                  : "text-gray-500 dark:text-palette-cream/70 hover:bg-gray-100 dark:hover:bg-white/10"
              )}
            >
              PM
            </button>
          </div>
        </div>
      </div>

      {/* Clock face */}
      <div className="relative w-[220px] h-[220px] mx-auto">
        {/* Clock circle background */}
        <div className="absolute inset-0 rounded-full bg-gray-100 dark:bg-white/5 border border-gray-200 dark:border-palette-cream/10" />

        {/* Center dot */}
        <div className="absolute top-1/2 left-1/2 w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-palette-dark dark:bg-palette-orange z-10" />

        {view === 'hours' ? (
          <>
            {/* Hour hand */}
            <div
              className="absolute top-1/2 left-1/2 origin-bottom w-1 bg-palette-dark dark:bg-palette-orange rounded-full z-5"
              style={{
                height: '70px',
                transform: `translateX(-50%) rotate(${(selectedHour % 12) * 30}deg)`,
                transformOrigin: 'center bottom',
                marginTop: '-70px'
              }}
            />

            {/* Hours (1-12) */}
            {hours.map((h, index) => {
              const angle = (index * 30 - 90) * (Math.PI / 180)
              const radius = 85
              const x = Math.cos(angle) * radius
              const y = Math.sin(angle) * radius
              return (
                <button
                  key={h}
                  onClick={() => handleHourClick(h)}
                  className={cn(
                    "absolute w-9 h-9 -translate-x-1/2 -translate-y-1/2 rounded-full text-sm font-medium transition-colors flex items-center justify-center",
                    selectedHour === h
                      ? "bg-palette-dark dark:bg-palette-orange text-white"
                      : "text-gray-600 dark:text-palette-cream/70 hover:bg-gray-200 dark:hover:bg-white/10"
                  )}
                  style={{
                    left: `calc(50% + ${x}px)`,
                    top: `calc(50% + ${y}px)`,
                  }}
                >
                  {h}
                </button>
              )
            })}
          </>
        ) : (
          <>
            {/* Minute hand */}
            <div
              className="absolute top-1/2 left-1/2 origin-bottom w-1 bg-palette-dark dark:bg-palette-orange rounded-full z-5"
              style={{
                height: '70px',
                transform: `translateX(-50%) rotate(${selectedMinute * 6}deg)`,
                transformOrigin: 'center bottom',
                marginTop: '-70px'
              }}
            />

            {/* Minutes */}
            {minutes.map((m) => {
              const angle = (m * 6 - 90) * (Math.PI / 180)
              const radius = 85
              const x = Math.cos(angle) * radius
              const y = Math.sin(angle) * radius
              return (
                <button
                  key={m}
                  onClick={() => handleMinuteClick(m)}
                  className={cn(
                    "absolute w-9 h-9 -translate-x-1/2 -translate-y-1/2 rounded-full text-sm font-medium transition-colors flex items-center justify-center",
                    selectedMinute === m
                      ? "bg-palette-dark dark:bg-palette-orange text-white"
                      : "text-gray-600 dark:text-palette-cream/70 hover:bg-gray-200 dark:hover:bg-white/10"
                  )}
                  style={{
                    left: `calc(50% + ${x}px)`,
                    top: `calc(50% + ${y}px)`,
                  }}
                >
                  {m.toString().padStart(2, '0')}
                </button>
              )
            })}
          </>
        )}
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

      <Popover>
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
            locale={locale}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
