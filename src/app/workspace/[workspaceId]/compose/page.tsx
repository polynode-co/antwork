'use client'

import React, { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  FileText
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { SimpleComposeForm } from '@/components/forms/posts/simple-compose-form'
import { ComposeSidebar } from '@/components/posts/compose-sidebar'
import { MediaFile } from '@/components/ui/media-upload'

export default function ComposePage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const { user } = useAuth()
  
  const { campaigns, currentWorkspace, refreshPosts } = useWorkspace()

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)

  // State for sidebar
  const [content, setContent] = useState('')
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('')

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 flex bg-palette-cream" style={{ marginLeft: 'var(--sidebar-width, 16rem)' }}>
      {/* Main Content Area */}
      <div className="flex-1 overflow-auto">
        <div className="max-w-4xl mx-auto p-6 md:p-8">
          {/* Header */}
          <div className="mb-8">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
              className="mb-4 text-palette-navy hover:bg-palette-gold/10"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Dashboard
            </Button>

            <div className="flex items-center gap-3 mb-6">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <FileText className="w-8 h-8 text-palette-navy" />
              </div>
              <div>
                <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Compose</h1>
                <p className="text-palette-navy/60 text-lg">
                  Create engaging content with AI assistance
                </p>
              </div>
            </div>
          </div>

          {/* Compose Form */}
          <SimpleComposeForm
            campaigns={workspaceCampaigns}
            content={content}
            setContent={setContent}
            mediaFiles={mediaFiles}
            setMediaFiles={setMediaFiles}
            selectedPlatforms={selectedPlatforms}
            setSelectedPlatforms={setSelectedPlatforms}
            publishMode={publishMode}
            setPublishMode={setPublishMode}
            scheduledDate={scheduledDate}
            setScheduledDate={setScheduledDate}
            scheduledTime={scheduledTime}
            setScheduledTime={setScheduledTime}
            onSuccess={async () => {
              // Refresh posts before redirecting
              await refreshPosts()
              // Redirect to posts page after successful creation
              router.push(`/workspace/${workspaceId}/posts`)
            }}
          />
        </div>
      </div>

      {/* Right Sidebar - Full Height, No Margins */}
      <div className="w-[400px] h-screen border-l border-gray-300 bg-white flex-shrink-0">
        <ComposeSidebar
          content={content}
          mediaFiles={mediaFiles}
          selectedPlatforms={selectedPlatforms}
          onSelectedPlatformsChange={setSelectedPlatforms}
          publishMode={publishMode}
          scheduledDate={scheduledDate}
          scheduledTime={scheduledTime}
          onPublishModeChange={setPublishMode}
          onScheduledDateChange={setScheduledDate}
          onScheduledTimeChange={setScheduledTime}
          userName={user?.displayName || 'User Name'}
          userHandle={user?.email?.split('@')[0] || 'username'}
          userAvatar={user?.photoURL || undefined}
        />
      </div>
    </div>
  )
}