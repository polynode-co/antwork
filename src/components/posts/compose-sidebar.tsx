'use client'

import React, { useState } from 'react'
import { ComposePreview, MediaFile } from './compose-preview'
import { ComposeSchedule } from './compose-schedule'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

interface ComposeSidebarProps {
  content: string
  mediaFiles: MediaFile[]
  selectedPlatforms: string[]
  onSelectedPlatformsChange: (platforms: string[]) => void
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  scheduledTime: string
  onPublishModeChange: (mode: 'now' | 'schedule') => void
  onScheduledDateChange: (date: string) => void
  onScheduledTimeChange: (time: string) => void
  userName?: string
  userHandle?: string
  userAvatar?: string
}

export function ComposeSidebar({
  content,
  mediaFiles,
  selectedPlatforms,
  onSelectedPlatformsChange,
  publishMode,
  scheduledDate,
  scheduledTime,
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
  userName,
  userHandle,
  userAvatar
}: ComposeSidebarProps) {
  const [activeTab, setActiveTab] = useState('preview')

  return (
    <div className="h-full flex flex-col">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col h-full">
        <TabsList className="w-full justify-start rounded-none border-b border-gray-200 bg-white p-0 h-auto flex-shrink-0">
          <TabsTrigger 
            value="preview" 
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-palette-navy data-[state=active]:bg-transparent data-[state=active]:text-palette-navy px-4 py-3 text-sm font-medium"
          >
            Preview
          </TabsTrigger>
          <TabsTrigger 
            value="schedule" 
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-palette-navy data-[state=active]:bg-transparent data-[state=active]:text-palette-navy px-4 py-3 text-sm font-medium"
          >
            Schedule
          </TabsTrigger>
        </TabsList>

        <div className="flex-1 overflow-auto">
          <TabsContent value="preview" className="p-4 m-0 h-full">
            <ComposePreview
              content={content}
              mediaFiles={mediaFiles}
              selectedPlatforms={selectedPlatforms}
              userName={userName}
              userHandle={userHandle}
              userAvatar={userAvatar}
            />
          </TabsContent>

          <TabsContent value="schedule" className="p-4 m-0 h-full">
            <ComposeSchedule
              publishMode={publishMode}
              scheduledDate={scheduledDate}
              scheduledTime={scheduledTime}
              onPublishModeChange={onPublishModeChange}
              onScheduledDateChange={onScheduledDateChange}
              onScheduledTimeChange={onScheduledTimeChange}
              selectedPlatforms={selectedPlatforms}
              onSelectedPlatformsChange={onSelectedPlatformsChange}
              userName={userName}
              userHandle={userHandle}
              userAvatar={userAvatar}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}

