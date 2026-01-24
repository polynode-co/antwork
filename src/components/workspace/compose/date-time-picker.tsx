'use client'

import React from 'react'
import { Calendar, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { useTranslations, useLocale } from 'next-intl'

interface DateTimePickerProps {
  date: string
  time: string
  onDateChange: (date: string) => void
  onTimeChange: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  mode?: 'compose' | 'review'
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

      <Select
        value={time}
        onValueChange={handleTimeSelect}
      >
        <SelectTrigger className="flex items-center gap-2 text-sm font-semibold rounded-lg px-4 py-2 h-auto border-2 bg-white dark:bg-palette-dark text-gray-700 dark:text-palette-cream border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark/80 flex-1 min-w-0">
          <Clock className="h-4 w-4 text-gray-700 dark:text-palette-cream flex-shrink-0" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-[300px]">
          {Array.from({ length: 24 }, (_, hour) => 
            Array.from({ length: 4 }, (_, quarter) => {
              const minutes = quarter * 15
              const timeValue = `${hour.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
              const displayTime = new Date(`2000-01-01T${timeValue}`).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: true
              })
              return (
                <SelectItem key={timeValue} value={timeValue}>
                  {displayTime}
                </SelectItem>
              )
            })
          )}
        </SelectContent>
      </Select>
    </div>
  )
}

