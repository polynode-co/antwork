'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { ComposePreview, MediaFile } from './compose-preview'
import { ComposeSchedule } from './compose-schedule'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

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
  onPublish?: () => void
  isPublishing?: boolean
  canPublish?: boolean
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
  onPublish,
  isPublishing = false,
  canPublish = true,
  userName,
  userHandle,
  userAvatar
}: ComposeSidebarProps) {
  const [activeTab, setActiveTab] = useState('preview')

  return (
    <div className="h-full flex flex-col bg-gradient-to-b from-white via-palette-cream/20 to-palette-cream/30 relative overflow-hidden">
      {/* Decorative background elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-30">
        {/* Gradient circles */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-bl from-palette-gold/10 via-blue-400/5 to-transparent rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-gradient-to-tr from-purple-400/10 to-pink-400/5 rounded-full blur-3xl" />
        
        {/* Scattered ant decorations */}
        <Image src="/logo.svg" alt="" width={24} height={24} className="absolute top-[10%] right-[15%] opacity-10 transform rotate-12" />
        <Image src="/logo.svg" alt="" width={20} height={20} className="absolute bottom-[20%] right-[20%] opacity-10 transform -rotate-30" />
        <Image src="/logo.svg" alt="" width={18} height={18} className="absolute top-[40%] right-[8%] opacity-10 transform rotate-45" />
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col h-full relative z-10">
        <div className="bg-white/80 backdrop-blur-sm border-b border-gray-200/50 flex-shrink-0">
          <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto">
            <TabsTrigger 
              value="preview" 
              className={cn(
                "relative rounded-none border-b-2 border-transparent bg-transparent px-6 py-4 text-sm font-semibold transition-all",
                "data-[state=active]:border-palette-gold data-[state=active]:text-palette-navy",
                "data-[state=inactive]:text-gray-500 hover:text-gray-700"
              )}
            >
              Preview
              {activeTab === 'preview' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-palette-gold to-transparent" />
              )}
            </TabsTrigger>
            <TabsTrigger 
              value="schedule" 
              className={cn(
                "relative rounded-none border-b-2 border-transparent bg-transparent px-6 py-4 text-sm font-semibold transition-all",
                "data-[state=active]:border-palette-gold data-[state=active]:text-palette-navy",
                "data-[state=inactive]:text-gray-500 hover:text-gray-700"
              )}
            >
              Schedule
              {activeTab === 'schedule' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-palette-gold to-transparent" />
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="flex-1 overflow-auto relative">
          <TabsContent value="preview" className="p-6 m-0 h-full">
            <ComposePreview
              content={content}
              mediaFiles={mediaFiles}
              selectedPlatforms={selectedPlatforms}
              userName={userName}
              userHandle={userHandle}
              userAvatar={userAvatar}
            />
          </TabsContent>

          <TabsContent value="schedule" className="p-6 m-0 h-full">
            <ComposeSchedule
              publishMode={publishMode}
              scheduledDate={scheduledDate}
              scheduledTime={scheduledTime}
              onPublishModeChange={onPublishModeChange}
              onScheduledDateChange={onScheduledDateChange}
              onScheduledTimeChange={onScheduledTimeChange}
              selectedPlatforms={selectedPlatforms}
              onSelectedPlatformsChange={onSelectedPlatformsChange}
              onPublish={onPublish}
              isPublishing={isPublishing}
              canPublish={canPublish}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}

