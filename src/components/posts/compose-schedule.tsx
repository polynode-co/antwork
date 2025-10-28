'use client'

import React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Clock, Link2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { PlatformSelector } from '@/components/forms/shared/platform-selector'

interface ComposeScheduleProps {
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  scheduledTime: string
  onPublishModeChange: (mode: 'now' | 'schedule') => void
  onScheduledDateChange: (date: string) => void
  onScheduledTimeChange: (time: string) => void
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
}

export function ComposeSchedule({
  publishMode,
  scheduledDate,
  scheduledTime,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  selectedPlatforms,
  onSelectedPlatformsChange
}: ComposeScheduleProps) {
  return (
    <div className="space-y-6">
      {/* Schedule Buttons */}
      <div className="flex gap-2">
        <Button
          variant={publishMode === 'schedule' ? 'outline' : 'default'}
          size="sm"
          onClick={() => onPublishModeChange('schedule')}
          className={publishMode === 'schedule' 
            ? 'flex-1 border-gray-300 bg-white hover:bg-gray-50' 
            : 'flex-1 bg-blue-500 hover:bg-blue-600 text-white'
          }
        >
          <Clock className="w-4 h-4 mr-2" />
          Pick time
        </Button>
        <Button
          variant="default"
          size="sm"
          className="flex-1 bg-blue-500 hover:bg-blue-600 text-white"
          onClick={() => onPublishModeChange('now')}
        >
          Post now
        </Button>
      </div>

      {/* Schedule Date & Time */}
      {publishMode === 'schedule' && (
        <div className="space-y-3 pb-6 border-b border-gray-200">
          <div>
            <Label htmlFor="scheduled-date" className="text-sm text-gray-700">Date</Label>
            <Input
              id="scheduled-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => onScheduledDateChange(e.target.value)}
              className="mt-1 border-gray-300 bg-white"
            />
          </div>
          <div>
            <Label htmlFor="scheduled-time" className="text-sm text-gray-700">Time</Label>
            <Input
              id="scheduled-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => onScheduledTimeChange(e.target.value)}
              className="mt-1 border-gray-300 bg-white"
            />
          </div>
        </div>
      )}

      {/* Select Accounts Section */}
      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
          Select Accounts
        </h3>
        <PlatformSelector
          selectedPlatforms={selectedPlatforms}
          onSelectedPlatformsChange={onSelectedPlatformsChange}
          mode="detailed"
        />
      </div>

      {/* Schedule Status */}
      {selectedPlatforms.length > 0 && (
        <div>
          {!publishMode || publishMode === 'now' ? (
            <Badge variant="outline" className="bg-gray-50 text-gray-600 border-gray-300">
              Not scheduled
            </Badge>
          ) : (
            scheduledDate && scheduledTime && (
              <Badge variant="outline" className="bg-blue-50 text-blue-600 border-blue-200">
                Scheduled for {new Date(`${scheduledDate} ${scheduledTime}`).toLocaleString()}
              </Badge>
            )
          )}
        </div>
      )}

      {/* Share Draft Section */}
      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
          Share Draft
        </h3>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-gray-500" />
            <span className="text-sm text-gray-700">Create link</span>
          </div>
          <div className="w-10 h-5 bg-gray-200 rounded-full relative cursor-pointer">
            <div className="w-4 h-4 bg-white rounded-full absolute top-0.5 left-0.5 shadow-sm"></div>
          </div>
        </div>
      </div>
    </div>
  )
}

