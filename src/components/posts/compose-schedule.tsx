'use client'

import React from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Clock, Calendar as CalendarIcon, Loader2, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { PlatformSelector } from '@/components/forms/shared/platform-selector'
import { cn } from '@/lib/utils'

interface ComposeScheduleProps {
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  scheduledTime: string
  onPublishModeChange: (mode: 'now' | 'schedule') => void
  onScheduledDateChange: (date: string) => void
  onScheduledTimeChange: (time: string) => void
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
  onPublish?: () => void
  isPublishing?: boolean
  canPublish?: boolean
}

export function ComposeSchedule({
  publishMode,
  scheduledDate,
  scheduledTime,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  selectedPlatforms,
  onSelectedPlatformsChange,
  onPublish,
  isPublishing = false,
  canPublish = true,
}: ComposeScheduleProps) {
  return (
    <div className="space-y-8">
      {/* Schedule and Publish Buttons */}
      <div className="flex gap-3">
        <Button
          onClick={() => onPublishModeChange(publishMode === 'schedule' ? 'now' : 'schedule')}
          size="lg"
          className={cn(
            "flex-1 font-semibold transition-all duration-300 shadow-md hover:shadow-lg",
            publishMode === 'schedule'
              ? "bg-gradient-to-r from-palette-gold via-yellow-500 to-palette-gold text-palette-navy hover:from-palette-gold/90 hover:via-yellow-400 hover:to-palette-gold/90 border-2 border-palette-gold/50"
              : "bg-white text-gray-700 border-2 border-gray-200 hover:border-palette-gold/50 hover:bg-palette-cream/50"
          )}
        >
          <Clock className={cn(
            "w-4 h-4 mr-2 transition-all",
            publishMode === 'schedule' && "animate-pulse"
          )} />
          Pick time
        </Button>
        
        {/* Publish/Schedule Button */}
        {onPublish && (
          <Button
            onClick={onPublish}
            disabled={!canPublish || isPublishing}
            size="lg"
            className={cn(
              "flex-1 font-semibold transition-all duration-300 shadow-lg hover:shadow-xl",
              "bg-gradient-to-r from-palette-gold via-yellow-500 to-palette-gold text-palette-navy",
              "hover:from-palette-gold/90 hover:via-yellow-400 hover:to-palette-gold/90",
              "border-2 border-palette-gold/50",
              (!canPublish || isPublishing) && "opacity-50 cursor-not-allowed"
            )}
          >
            {isPublishing ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}
              </>
            ) : (
              <>
                {publishMode === 'now' ? (
                  <>
                    <Plus className="w-4 h-4 mr-2" />
                    Post Now
                  </>
                ) : (
                  <>
                    <CalendarIcon className="w-4 h-4 mr-2" />
                    Schedule Post
                  </>
                )}
                <Image
                  src="/logo.svg"
                  alt=""
                  width={14}
                  height={14}
                  className="ml-2 opacity-80"
                />
              </>
            )}
          </Button>
        )}
      </div>

      {/* Schedule Date & Time */}
      {publishMode === 'schedule' && (
        <div className="space-y-4 pb-6 border-b border-gray-200/50 relative">
          {/* Decorative ornament */}
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-24 h-0.5 bg-gradient-to-r from-transparent via-palette-gold/40 to-transparent rounded-full" />
          
          <div className="relative">
            <Label htmlFor="scheduled-date" className="text-sm font-semibold text-palette-navy mb-2 block">
              Date
            </Label>
            <Input
              id="scheduled-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => onScheduledDateChange(e.target.value)}
              className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors"
            />
          </div>
          <div className="relative">
            <Label htmlFor="scheduled-time" className="text-sm font-semibold text-palette-navy mb-2 block">
              Time
            </Label>
            <Input
              id="scheduled-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => onScheduledTimeChange(e.target.value)}
              className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors"
            />
          </div>
        </div>
      )}

      {/* Select Accounts Section */}
      <div className="relative">
        {/* Section Header with decorative elements */}
        <div className="flex items-center gap-3 mb-4">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-300 to-transparent" />
          <h3 className="text-xs font-bold text-palette-navy uppercase tracking-widest flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-palette-gold rounded-full" />
            Select Accounts
            <div className="w-1.5 h-1.5 bg-palette-gold rounded-full" />
          </h3>
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-300 to-transparent" />
        </div>
        
        <PlatformSelector
          selectedPlatforms={selectedPlatforms}
          onSelectedPlatformsChange={onSelectedPlatformsChange}
          mode="detailed"
          size="md"
        />
      </div>

      {/* Schedule Status - Only show when scheduled */}
      {selectedPlatforms.length > 0 && publishMode === 'schedule' && scheduledDate && scheduledTime && (
        <div className="flex justify-center">
          <Badge 
            variant="outline" 
            className="bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 border-blue-300 px-4 py-1.5 font-medium shadow-sm"
          >
            <CalendarIcon className="w-3 h-3 mr-1.5" />
            Scheduled for {new Date(`${scheduledDate} ${scheduledTime}`).toLocaleString()}
          </Badge>
        </div>
      )}
    </div>
  )
}

