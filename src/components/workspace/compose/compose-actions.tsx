'use client'

import React from 'react'
import { Calendar, Send, Save, FileText as FileTextIcon, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DateTimePicker } from './date-time-picker'

interface ComposeActionsProps {
  mode: 'compose' | 'review'
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  editDate?: string
  editTime?: string
  isSavingDraft?: boolean
  isPosting?: boolean
  previewTheme: 'light' | 'dark'
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  onPostNow?: () => void
  onSchedule?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
  onEditDateChange?: (date: string) => void
  onEditTimeChange?: (time: string) => void
  onDateTimeUpdate?: (date: string, time: string) => void
  isLoadingDrafts?: boolean
  hasValidationErrors?: boolean
}

export function ComposeActions({
  mode,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  editDate,
  editTime,
  isSavingDraft = false,
  isPosting = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  previewTheme: _previewTheme,
  onShowDraftSelection,
  onSaveDraft,
  onPostNow,
  onSchedule,
  onPublishModeChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPreviewThemeChange: _onPreviewThemeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  onEditDateChange,
  onEditTimeChange,
  onDateTimeUpdate,
  isLoadingDrafts = false,
  hasValidationErrors = false,
}: ComposeActionsProps) {
  return (
    <div className="flex items-center justify-between pt-4 border-t border-gray-200">
      <div className="flex items-center gap-2">
        {/* Load Draft Button */}
        {onShowDraftSelection && (
          <Button
            variant="outline"
            onClick={onShowDraftSelection}
            className="flex items-center gap-2 h-9 px-4 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 hover:border-gray-400 shadow-sm font-medium"
            disabled={isLoadingDrafts}
          >
            <FileTextIcon className="h-4 w-4" />
            {isLoadingDrafts ? 'Loading...' : 'Load Draft'}
          </Button>
        )}

        {/* Save Draft Button */}
        {onSaveDraft && (
          <Button
            variant="outline"
            onClick={onSaveDraft}
            disabled={isSavingDraft}
            className="flex items-center gap-2 h-9 px-4 border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 hover:border-gray-400 shadow-sm font-medium"
          >
            {isSavingDraft ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Draft
          </Button>
        )}

        {/* Date and Time Picker - Always visible */}
        {mode === 'compose' && publishMode === 'schedule' && scheduledDate !== undefined && scheduledTime !== undefined && (
          <DateTimePicker
            date={scheduledDate}
            time={scheduledTime}
            onDateChange={(date) => onScheduledDateChange?.(date)}
            onTimeChange={(time) => onScheduledTimeChange?.(time)}
            mode="compose"
          />
        )}
        {mode === 'review' && editDate !== undefined && editTime !== undefined && (
          <DateTimePicker
            date={editDate}
            time={editTime}
            onDateChange={(date) => onEditDateChange?.(date)}
            onTimeChange={(time) => onEditTimeChange?.(time)}
            onDateTimeUpdate={onDateTimeUpdate}
            mode="review"
          />
        )}
      </div>

      <div className="flex items-center gap-2">
        {/* Publish Mode Toggle */}
        {onPublishModeChange && (
          <div className="flex items-center gap-1 border border-gray-300 rounded-md p-1 bg-white shadow-sm">
            <Button
              variant={publishMode === 'now' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('now')}
              className={cn(
                "h-9 px-4 text-sm font-medium transition-all",
                publishMode === 'now' 
                  ? "bg-palette-gold hover:bg-palette-gold/90 text-white shadow-sm" 
                  : "text-gray-700 hover:bg-gray-50"
              )}
            >
              Now
            </Button>
            <Button
              variant={publishMode === 'schedule' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('schedule')}
              className={cn(
                "h-9 px-4 text-sm font-medium transition-all",
                publishMode === 'schedule' 
                  ? "bg-blue-600 hover:bg-blue-700 text-white shadow-sm" 
                  : "text-gray-700 hover:bg-gray-50"
              )}
            >
              Schedule
            </Button>
          </div>
        )}

        {/* Schedule Button */}
        {onSchedule && publishMode === 'schedule' && (
          <Button
            onClick={onSchedule}
            disabled={!scheduledDate || !scheduledTime || isSavingDraft || hasValidationErrors}
            className="flex items-center gap-2 h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Calendar className="h-4 w-4" />
            Schedule
          </Button>
        )}

        {/* Post Now Button */}
        {onPostNow && publishMode === 'now' && (
          <Button
            onClick={onPostNow}
            disabled={isPosting || isSavingDraft || hasValidationErrors}
            className="flex items-center gap-2 h-9 px-4 bg-palette-gold hover:bg-palette-gold/90 text-white font-medium shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isPosting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Post Now
          </Button>
        )}

      </div>
    </div>
  )
}

