'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { MediaFile } from '@/components/ui/media-upload'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'

export default function ComposePage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const { user } = useAuth()
  
  const { campaigns, currentWorkspace, refreshPosts, scheduledPosts } = useWorkspace()
  const { socialAccounts, loading: socialAccountsLoading } = useSocialAccounts()

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  
  // Get workspace-specific posts (same source as posts page)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // State for sidebar
  const [content, setContent] = useState('')
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('')
  const [selectedCampaign, setSelectedCampaign] = useState('')

  // Initialize campaign from URL query parameter if present
  useEffect(() => {
    const campaignIdFromUrl = searchParams.get('campaignId')
    if (campaignIdFromUrl && workspaceCampaigns.some(c => c.id === campaignIdFromUrl)) {
      setSelectedCampaign(campaignIdFromUrl)
    }
  }, [searchParams, workspaceCampaigns])
  const [isSaving, setIsSaving] = useState(false)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)

  // State for draft selector
  const [availableDrafts, setAvailableDrafts] = useState<ScheduledPost[]>([])
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false)
  const [showDraftSelection, setShowDraftSelection] = useState(false)

  // Memoize draft IDs to detect changes without causing infinite loops
  const draftIdsString = useMemo(() => {
    return workspacePosts
      .filter(post => post.status === 'draft')
      .map(post => post.id)
      .sort()
      .join(',')
  }, [workspacePosts])

  // Load available drafts - use same source as posts page (scheduledPosts from workspace context)
  const loadAvailableDrafts = useCallback(async (forceRefresh = false) => {
    if (!workspaceId) return

    setIsLoadingDrafts(true)
    try {
      let allDrafts: ScheduledPost[] = []
      
      // If force refresh, fetch directly from database to ensure we have latest data
      if (forceRefresh) {
        const draftsFromDb = await DatabaseService.getDraftPostsByWorkspace(workspaceId)
        allDrafts = draftsFromDb
        console.log('Loaded drafts from database (force refresh):', allDrafts.length, allDrafts)
      } else {
        // Use drafts from workspace context (same as posts page)
        allDrafts = workspacePosts.filter(post => post.status === 'draft')
        console.log('Loaded drafts from workspace context:', allDrafts.length, allDrafts)
      }
      
      // Exclude cleared drafts (same logic as posts table - show all workspace drafts)
      const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
      console.log('Cleared drafts:', clearedDrafts)
      
      const filteredDrafts = allDrafts
        .filter(draft => !clearedDrafts.includes(draft.id))
        .slice(0, 10) // Limit to 10 most recent
      
      console.log('Filtered drafts:', filteredDrafts.length, filteredDrafts)
      setAvailableDrafts(filteredDrafts)
    } catch (error) {
      console.error('Error loading drafts:', error)
      toast.error('Failed to load drafts')
    } finally {
      setIsLoadingDrafts(false)
    }
  }, [workspaceId, workspacePosts])

  // Load a specific draft
  const loadDraft = useCallback(async (draftPost: ScheduledPost) => {
    try {
      setContent(draftPost.content.text || '')
      setSelectedPlatforms(draftPost.platforms || [])
      setSelectedCampaign(draftPost.campaignId || '')
      setDraftId(draftPost.id)
      
      // Load media URLs if they exist
      if (draftPost.content?.mediaUrls && draftPost.content.mediaUrls.length > 0) {
        const files: MediaFile[] = draftPost.content.mediaUrls.map((url) => ({
          file: new File([], url.split('/').pop() || 'media'),
          preview: url,
          type: url.includes('video') ? 'video' : 'image',
          firebaseUrl: url
        }))
        setMediaFiles(files)
      } else {
        setMediaFiles([])
      }
      
      if (draftPost.scheduledFor) {
        const date = new Date(draftPost.scheduledFor)
        setScheduledDate(date.toISOString().split('T')[0])
        const hours = date.getHours().toString().padStart(2, '0')
        const minutes = date.getMinutes().toString().padStart(2, '0')
        setScheduledTime(`${hours}:${minutes}`)
        setPublishMode('schedule')
      } else {
        setPublishMode('now')
        setScheduledDate('')
        setScheduledTime('')
      }
      
      setShowDraftSelection(false)
      toast.success('Draft loaded')
    } catch (error) {
      console.error('Error loading draft:', error)
      toast.error('Failed to load draft')
    }
  }, [setContent, setSelectedPlatforms, setSelectedCampaign, setDraftId, setMediaFiles, setScheduledDate, setScheduledTime, setPublishMode])

  // Load drafts when component mounts or when draft IDs change (using string to avoid infinite loops)
  useEffect(() => {
    loadAvailableDrafts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, draftIdsString]) // Only depend on draftIdsString, not loadAvailableDrafts to avoid loops

  // Manual save draft function
  const handleSaveDraft = async () => {
    if (!user?.uid || !workspaceId) {
      toast.error('You must be logged in to save a draft')
      return
    }
    
    // Don't save if there's no content
    if (!content.trim()) {
      toast.error('Please enter some content before saving as draft')
      return
    }

    setIsSaving(true)
    
    try {
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        try {
          finalMediaUrls = await uploadMediaFiles(mediaFiles)
          
          // Update mediaFiles with Firebase URLs
          
          // Map blob URLs to Firebase URLs
          const blobToFirebaseMap = new Map<string, string>()
          let blobIndex = 0
          mediaFiles.forEach(file => {
            if (file.preview?.startsWith('blob:')) {
              if (blobIndex < finalMediaUrls.length) {
                blobToFirebaseMap.set(file.preview, finalMediaUrls[blobIndex])
                blobIndex++
              }
            }
          })
          
          setMediaFiles(prevFiles => {
            return prevFiles.map(file => {
              // If file has a blob URL, replace it with Firebase URL
              if (file.preview?.startsWith('blob:') && blobToFirebaseMap.has(file.preview)) {
                const firebaseUrl = blobToFirebaseMap.get(file.preview)!
                return {
                  ...file,
                  preview: firebaseUrl,
                  firebaseUrl: firebaseUrl
                }
              }
              return file
            })
          })
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error('Failed to upload media files. Please try again.')
          setIsSaving(false)
          return
        }
      }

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

      // If we're working on an existing draft, update it. Otherwise, create a new one.
      const id = await DatabaseService.saveDraftPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: finalMediaUrls
        },
        platforms: selectedPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads')[],
        scheduledFor,
        campaignId: selectedCampaign || null
      } as Partial<ScheduledPost>, draftId ? {
        // Update existing draft if we have one
        updateDraftId: draftId
      } : {
        // Create new draft if we don't have a draftId
        createNew: true
      })
      
      setDraftId(id)
      
      // Remove from cleared drafts list if it was there (user saved again after clearing)
      try {
        const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
        const updatedClearedDrafts = clearedDrafts.filter((draftId: string) => draftId !== id)
        sessionStorage.setItem('clearedDrafts', JSON.stringify(updatedClearedDrafts))
      } catch (error) {
        console.error('Error updating cleared drafts:', error)
      }
      
      // Refresh workspace posts to get latest data from DB
      await refreshPosts()
      
      // Refresh available drafts list - force refresh from DB to ensure we have latest data
      // This avoids race condition where workspacePosts might not be updated yet
      await loadAvailableDrafts(true)
      
      toast.success('Draft saved successfully')
    } catch (error) {
      console.error('Error saving draft:', error)
      toast.error('Failed to save draft')
    } finally {
      setIsSaving(false)
    }
  }

  // Helper function to upload media files to Firebase Storage
  const uploadMediaFiles = useCallback(async (files: MediaFile[]): Promise<string[]> => {
    if (!user?.uid || !workspaceId) {
      throw new Error('User or workspace not available')
    }

    // Filter out files that are already uploaded (have Firebase URLs)
    const filesToUpload = files.filter(file => {
      // If preview is a Firebase URL, it's already uploaded
      return !(file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
    })

    if (filesToUpload.length === 0) {
      // All files already have Firebase URLs
      return files
        .map(file => file.preview)
        .filter((url): url is string => !!url && url.startsWith('http'))
    }

    // Upload new files to workspace media storage
    const uploadPromises = filesToUpload.map(async (mediaFile) => {
      // Upload to workspace media storage
      const url = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
      
      // Determine file type
      let fileType: 'image' | 'video' | 'other' = 'other'
      if (mediaFile.file.type.startsWith('image/')) {
        fileType = 'image'
      } else if (mediaFile.file.type.startsWith('video/')) {
        fileType = 'video'
      }
      
      // Save metadata to Firestore media collection
      await fetch(`/api/workspace/${workspaceId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          name: mediaFile.file.name,
          type: fileType,
          size: mediaFile.file.size,
          userId: user.uid,
          tags: ['compose'] // Tag media from compose page
        })
      })
      
      return url
    })

    const newUrls = await Promise.all(uploadPromises)
    
    // Combine existing Firebase URLs with newly uploaded ones
    const existingUrls = files
      .filter(file => file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
      .map(file => file.preview!)
    
    return [...existingUrls, ...newUrls]
  }, [user?.uid, workspaceId])

  // Handle media file addition/removal - keep as blob URLs for preview, upload only when saving/publishing
  const handleMediaFilesChange = useCallback((newFiles: MediaFile[]) => {
    // Just update the files state - don't upload yet
    // Files will be uploaded when saving draft or publishing
    setMediaFiles(newFiles)
  }, [])

  // Delete draft function
  const handleDeleteDraft = async () => {
    if (draftId) {
      try {
        await DatabaseService.deleteScheduledPost(draftId)
        await refreshPosts() // Refresh workspace posts
        setDraftId(null)
      } catch (error) {
        console.error('Error deleting draft post:', error)
      }
    }
  }

  // Reset draft ID function (for when content is cleared but draft should remain)
  const handleResetDraftId = useCallback(() => {
    setDraftId(null)
  }, [])

  // Clear draft after successful post
  const handleSuccess = async () => {
    if (draftId) {
      try {
        await DatabaseService.deleteScheduledPost(draftId)
        
        // Remove from cleared drafts list if it was there
        try {
          const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
          const updatedClearedDrafts = clearedDrafts.filter((id: string) => id !== draftId)
          sessionStorage.setItem('clearedDrafts', JSON.stringify(updatedClearedDrafts))
        } catch (error) {
          console.error('Error updating cleared drafts:', error)
        }
        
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



  // Get workspace-specific posts for ComposeCanvas
  const workspacePostsForCanvas = scheduledPosts.filter(p => p.workspaceId === workspaceId)
  
  // Determine selected campaign ID for canvas
  const selectedCampaignId = selectedCampaign || undefined
  const selectedCampaignObj = workspaceCampaigns.find(c => c.id === selectedCampaign)

  // Create draft post for ComposeCanvas if we have content
  // NOTE: This hook must be called before any early returns to maintain hook order
  const draftPostForCanvas: ScheduledPost | null = React.useMemo(() => {
    // Always create a draft post for compose mode, even if empty, so user can start typing
    const previewMediaUrls = mediaFiles
      .map(file => file.preview)
      .filter((url): url is string => !!url && (url.startsWith('http') || url.startsWith('blob:')))

    // Calculate scheduled date
    let scheduledFor = new Date()
    if (publishMode === 'schedule' && scheduledDate && scheduledTime) {
      scheduledFor = new Date(scheduledDate)
      const [hours, minutes] = scheduledTime.split(':')
      scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)
    } else {
      // For 'now' mode, set a default future time
      scheduledFor = new Date()
      scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
    }

    return {
      id: draftId || 'draft-preview',
      workspaceId,
      ownerId: user?.uid || '',
      createdBy: user?.uid || '',
      updatedBy: user?.uid || '',
      createdAt: new Date(),
      updatedAt: new Date(),
      content: {
        text: content,
        mediaUrls: previewMediaUrls.filter(url => url.startsWith('http')), // Only HTTP URLs for final post
        hashtags: [],
        mentions: []
      },
      platforms: selectedPlatforms.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        return account?.platform || 'x'
      }) as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest')[],
      scheduledFor,
      status: 'draft' as const,
      campaignId: selectedCampaign || null,
      platformStatus: {}
    }
  }, [content, mediaFiles, selectedPlatforms, draftId, workspaceId, user?.uid, publishMode, scheduledDate, scheduledTime, selectedCampaign, socialAccounts])

  // Handle draft update callback
  const handleDraftUpdate = React.useCallback(async (updates: Partial<ScheduledPost>) => {
    if (!user?.uid || !workspaceId) return

    // Update local state based on updates
    if (updates.content?.text !== undefined) {
      setContent(updates.content.text)
    }
    if (updates.platforms) {
      setSelectedPlatforms(updates.platforms as string[])
    }
    if (updates.scheduledFor) {
      const date = new Date(updates.scheduledFor)
      setScheduledDate(date.toISOString().split('T')[0])
      const hours = date.getHours().toString().padStart(2, '0')
      const minutes = date.getMinutes().toString().padStart(2, '0')
      setScheduledTime(`${hours}:${minutes}`)
    }
    if (updates.content?.mediaUrls) {
      // Update media files if needed
      // This is a simplified update - in a real scenario you'd need to handle this more carefully
    }
  }, [user?.uid, workspaceId, setContent, setSelectedPlatforms, setScheduledDate, setScheduledTime])

  // Handle post now action
  const handlePostNow = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error('You must be logged in to post')
      return
    }

    if (!content.trim() && mediaFiles.length === 0) {
      toast.error('Please enter some content or add media before posting')
      return
    }

    if (selectedPlatforms.length === 0) {
      toast.error('Please select at least one platform')
      return
    }

    setIsPublishing(true)
    try {
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        finalMediaUrls = await uploadMediaFiles(mediaFiles)
      }

      // Create post scheduled for now
      const scheduledFor = new Date()
      scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)

      await DatabaseService.createScheduledPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: finalMediaUrls
        },
        platforms: selectedPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads')[],
        scheduledFor,
        campaignId: selectedCampaign || null,
        status: 'scheduled' as const
      } as ScheduledPost)

      await handleSuccess()
    } catch (error) {
      console.error('Error posting:', error)
      toast.error('Failed to post')
    } finally {
      setIsPublishing(false)
    }
  }, [user?.uid, workspaceId, content, mediaFiles, selectedPlatforms, selectedCampaign, uploadMediaFiles, handleSuccess])

  // Handle schedule action
  const handleSchedule = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error('You must be logged in to schedule')
      return
    }

    if (!content.trim() && mediaFiles.length === 0) {
      toast.error('Please enter some content or add media before scheduling')
      return
    }

    if (selectedPlatforms.length === 0) {
      toast.error('Please select at least one platform')
      return
    }

    if (!scheduledDate || !scheduledTime) {
      toast.error('Please select a date and time')
      return
    }

    setIsSaving(true)
    try {
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        finalMediaUrls = await uploadMediaFiles(mediaFiles)
      }

      // Create scheduled post
      const scheduledFor = new Date(scheduledDate)
      const [hours, minutes] = scheduledTime.split(':')
      scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)

      await DatabaseService.createScheduledPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: finalMediaUrls
        },
        platforms: selectedPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads')[],
        scheduledFor,
        campaignId: selectedCampaign || null,
        status: 'scheduled' as const
      } as ScheduledPost)

      await handleSuccess()
    } catch (error) {
      console.error('Error scheduling:', error)
      toast.error('Failed to schedule post')
    } finally {
      setIsSaving(false)
    }
  }, [user?.uid, workspaceId, content, mediaFiles, selectedPlatforms, selectedCampaign, scheduledDate, scheduledTime, uploadMediaFiles, handleSuccess])

  // Early return check must come AFTER all hooks are called
  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-palette-cream">
      <div className="flex-1 overflow-hidden relative">
        <div className="w-full h-full py-3 sm:py-4 md:py-6 lg:py-8">
          <ComposeCanvas
              workspaceId={workspaceId}
              campaignId={selectedCampaignId}
              campaign={selectedCampaignObj || null}
              reviewPosts={workspacePostsForCanvas.filter(p => p.campaignId === selectedCampaignId || !selectedCampaignId)}
              scheduledPosts={workspacePostsForCanvas}
              campaigns={workspaceCampaigns}
              socialAccounts={socialAccounts}
              currentView="post"
              selectedPostId={draftPostForCanvas.id}
              onPostSelect={() => {}}
              onViewChange={() => {}}
              refreshPosts={refreshPosts}
              user={user}
              draftPost={draftPostForCanvas}
              onDraftUpdate={handleDraftUpdate}
              // Compose page specific props
              mode="compose"
              availableDrafts={availableDrafts}
              isLoadingDrafts={isLoadingDrafts}
              onLoadDraft={loadDraft}
              onShowDraftSelection={async () => {
                await loadAvailableDrafts(false)
                setShowDraftSelection(true)
              }}
              onHideDraftSelection={() => {
                setShowDraftSelection(false)
              }}
              showDraftSelection={showDraftSelection}
              onSaveDraft={handleSaveDraft}
              isSavingDraft={isSaving}
              onPostNow={handlePostNow}
              isPosting={isPublishing}
              onSchedule={handleSchedule}
              publishMode={publishMode}
              scheduledDate={scheduledDate}
              scheduledTime={scheduledTime}
              onPublishModeChange={setPublishMode}
              onScheduledDateChange={setScheduledDate}
              onScheduledTimeChange={setScheduledTime}
            />
        </div>
      </div>
    </div>
  )
}