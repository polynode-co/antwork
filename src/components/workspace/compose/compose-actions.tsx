'use client'

import React from 'react'
import { Calendar, Send, Save, FileText as FileTextIcon, Loader2, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { cn } from '@/lib/utils'

interface ComposeActionsProps {
  mode: 'compose' | 'review'
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  isSavingDraft?: boolean
  isPosting?: boolean
  previewTheme: 'light' | 'dark'
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  onPostNow?: () => void
  onSchedule?: () => void
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onPreviewThemeChange: (theme: 'light' | 'dark') => void
  isLoadingDrafts?: boolean
}

export function ComposeActions({
  mode,
  publishMode = 'now',
  scheduledDate,
  scheduledTime,
  isSavingDraft = false,
  isPosting = false,
  previewTheme,
  onShowDraftSelection,
  onSaveDraft,
  onPostNow,
  onSchedule,
  onPublishModeChange,
  onPreviewThemeChange,
  isLoadingDrafts = false,
}: ComposeActionsProps) {
  if (mode !== 'compose') {
    return null
  }

  return (
    <div className="flex items-center justify-between pt-4 border-t border-gray-200">
      <div className="flex items-center gap-2">
        {/* Load Draft Button */}
        {onShowDraftSelection && (
          <Button
            variant="outline"
            onClick={onShowDraftSelection}
            className="flex items-center gap-2"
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
            className="flex items-center gap-2"
          >
            {isSavingDraft ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Draft
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2">
        {/* Publish Mode Toggle */}
        {onPublishModeChange && (
          <div className="flex items-center gap-1 border border-gray-300 rounded-lg p-1 bg-white">
            <Button
              variant={publishMode === 'now' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('now')}
              className={cn(
                "h-8 px-3 text-xs",
                publishMode === 'now' && "bg-palette-gold hover:bg-palette-gold/90 text-white"
              )}
            >
              Now
            </Button>
            <Button
              variant={publishMode === 'schedule' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => onPublishModeChange('schedule')}
              className={cn(
                "h-8 px-3 text-xs",
                publishMode === 'schedule' && "bg-blue-600 hover:bg-blue-700 text-white"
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
            disabled={!scheduledDate || !scheduledTime || isSavingDraft}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Calendar className="h-4 w-4" />
            Schedule
          </Button>
        )}

        {/* Post Now Button */}
        {onPostNow && publishMode === 'now' && (
          <Button
            onClick={onPostNow}
            disabled={isPosting || isSavingDraft}
            className="flex items-center gap-2 bg-gradient-to-br from-palette-gold via-palette-gold to-amber-600 hover:from-palette-gold/95 text-white"
          >
            {isPosting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Post Now
          </Button>
        )}

        {/* Theme Toggle */}
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon"
                variant="outline"
                onClick={() => onPreviewThemeChange(previewTheme === 'light' ? 'dark' : 'light')}
                className="h-9 w-9"
              >
                {previewTheme === 'light' ? (
                  <Moon className="h-4 w-4" />
                ) : (
                  <Sun className="h-4 w-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent className="bg-gray-800 text-white">
              <p>Toggle {previewTheme === 'light' ? 'Dark' : 'Light'} Mode</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  )
}

