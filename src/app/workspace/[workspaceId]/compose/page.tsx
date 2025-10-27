'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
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
import { DatabaseService } from '@/services/database-service'
import { Badge } from '@/components/ui/badge'
import { Save } from 'lucide-react'
import { ScheduledPost } from '@/types/database'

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
  const [selectedCampaign, setSelectedCampaign] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [draftId, setDraftId] = useState<string | null>(null)
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  // Load existing draft post on mount
  useEffect(() => {
    const loadDraft = async () => {
      if (!user?.uid || !workspaceId) return

      try {
        const draftPost = await DatabaseService.getDraftPost(user.uid, workspaceId)
        
        if (draftPost) {
          setContent(draftPost.content.text || '')
          setSelectedPlatforms(draftPost.platforms || [])
          setSelectedCampaign(draftPost.campaignId || '')
          setDraftId(draftPost.id)
          
          if (draftPost.scheduledFor) {
            const date = new Date(draftPost.scheduledFor)
            setScheduledDate(date.toISOString().split('T')[0])
            const hours = date.getHours().toString().padStart(2, '0')
            const minutes = date.getMinutes().toString().padStart(2, '0')
            setScheduledTime(`${hours}:${minutes}`)
            setPublishMode('schedule')
          } else {
            setPublishMode('now')
          }
          
          setLastSaved(draftPost.updatedAt)
        }
      } catch (error) {
        console.error('Error loading draft:', error)
      }
    }

    loadDraft()
  }, [user?.uid, workspaceId])

  // Auto-save draft post with debouncing
  const saveDraft = useCallback(async () => {
    if (!user?.uid || !workspaceId) return
    
    // Don't save if there's no content
    if (!content.trim()) return

    setIsSaving(true)
    
    try {
      let scheduledFor: Date | undefined
      if (publishMode === 'schedule' && scheduledDate && scheduledTime) {
        scheduledFor = new Date(scheduledDate)
        const [hours, minutes] = scheduledTime.split(':')
        scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)
      } else {
        // For 'now' mode, set a default future time
        scheduledFor = new Date()
        scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
      }

      const id = await DatabaseService.saveDraftPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: mediaFiles.map(f => f.preview)
        },
        platforms: selectedPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads')[],
        scheduledFor,
        campaignId: selectedCampaign || null
      } as Partial<ScheduledPost>)
      
      setDraftId(id)
      setLastSaved(new Date())
    } catch (error) {
      console.error('Error saving draft:', error)
    } finally {
      setIsSaving(false)
    }
  }, [user?.uid, workspaceId, content, mediaFiles, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign])

  // Debounced auto-save
  useEffect(() => {
    // Clear existing timeout
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }

    // Set new timeout
    saveTimeoutRef.current = setTimeout(() => {
      saveDraft()
    }, 1000) // Save 1 second after user stops typing

    // Cleanup
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current)
      }
    }
  }, [content, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign, saveDraft])

  // Clear draft after successful post
  const handleSuccess = async () => {
    if (draftId) {
      try {
        await DatabaseService.deleteScheduledPost(draftId)
        setDraftId(null)
      } catch (error) {
        console.error('Error deleting draft post:', error)
      }
    }
    
    // Refresh posts before redirecting
    await refreshPosts()
    // Redirect to posts page after successful creation
    router.push(`/workspace/${workspaceId}/posts`)
  }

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

            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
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
              
              {/* Auto-save indicator */}
              <div className="flex items-center gap-2">
                {isSaving ? (
                  <Badge variant="outline" className="bg-blue-50 text-blue-600 border-blue-200">
                    <Save className="w-3 h-3 mr-1 animate-pulse" />
                    Saving...
                  </Badge>
                ) : lastSaved && (
                  <Badge variant="outline" className="bg-green-50 text-green-600 border-green-200">
                    <Save className="w-3 h-3 mr-1" />
                    Saved {new Date(lastSaved).toLocaleTimeString()}
                  </Badge>
                )}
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
            scheduledDate={scheduledDate}
            setScheduledDate={setScheduledDate}
            scheduledTime={scheduledTime}
            setScheduledTime={setScheduledTime}
            onSuccess={handleSuccess}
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