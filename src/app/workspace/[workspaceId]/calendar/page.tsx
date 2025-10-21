'use client'

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { SchedulerCalendar } from '@/components/calendar/scheduler-calendar'
import { useParams } from 'next/navigation'

export default function WorkspaceCalendar() {
  const { 
    campaigns, 
    scheduledPosts, 
    currentCampaign,
    refreshPosts 
  } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  
  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => 
    workspaceCampaigns.some(c => c.id === p.campaignId)
  )

  return (
    <div className="h-screen flex flex-col bg-sidebar overflow-hidden">
      <SchedulerCalendar
        scheduledPosts={workspacePosts}
        campaigns={workspaceCampaigns}
        currentCampaign={currentCampaign}
        onPostsChanged={refreshPosts}
        calendarTestId="workspace-calendar"
      />
    </div>
  )
}

