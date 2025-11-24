'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { SimpleComposeForm } from '@/components/forms/posts/simple-compose-form'
import { MediaFile } from '@/components/ui/media-upload'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { InstagramPreview } from '@/components/posts/platform-previews'
import { usePreviewTheme } from '@/components/posts/platform-previews/use-preview-theme'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight } from 'lucide-react'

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
  const [handlePublish, setHandlePublish] = useState<(() => void) | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)
  const [canPublish, setCanPublish] = useState(false)
  const [formWidth, setFormWidth] = useState<'half' | 'full' | 'collapsed'>('full')
  
  // Memoize the callback to prevent recreating it on every render
  const handlePublishReady = useCallback((publishFn: () => void, publishing: boolean, canPublishState: boolean) => {
    setHandlePublish(() => publishFn)
    setIsPublishing(publishing)
    setCanPublish(canPublishState)
  }, [])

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

  // Create a temporary ScheduledPost for preview
  // Use preview URLs from mediaFiles (including blob URLs) for preview
  const previewMediaUrls = mediaFiles
    .map(file => file.preview)
    .filter((url): url is string => !!url)
  
  const previewPost: ScheduledPost = {
    id: draftId || 'preview',
    workspaceId,
    ownerId: user?.uid || '',
    createdBy: user?.uid || '',
    updatedBy: user?.uid || '',
    createdAt: new Date(),
    updatedAt: new Date(),
    content: {
      text: content,
      mediaUrls: previewMediaUrls, // Use preview URLs (blob or Firebase) for preview
      hashtags: [],
      mentions: []
    },
    platforms: selectedPlatforms.map(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      return account?.platform || 'x'
    }) as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest')[],
    scheduledFor: publishMode === 'schedule' && scheduledDate && scheduledTime
      ? (() => {
          const date = new Date(scheduledDate)
          const [hours, minutes] = scheduledTime.split(':')
          date.setHours(parseInt(hours), parseInt(minutes), 0, 0)
          return date
        })()
      : new Date(),
    status: 'draft' as const,
    campaignId: selectedCampaign || null,
    platformStatus: {}
  }

  // Get selected accounts for preview
  const selectedAccounts = socialAccounts.filter(account => selectedPlatforms.includes(account.id))

  // Get the first selected account for theme management
  const firstAccount = selectedAccounts[0]
  const { theme, toggleTheme } = usePreviewTheme(firstAccount?.platform || 'instagram')

  // Create media types mapping for preview
  const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
  mediaFiles.forEach(file => {
    if (file.preview) {
      mediaTypesMap.set(file.preview, file.type)
    }
  })

  // Use a single unified preview with mobile phone frame for all platforms
  const renderUnifiedPreview = () => {
    // Use the first selected account as the initial platform
    if (!firstAccount) return null

    return (
      <InstagramPreview 
        post={previewPost} 
        account={firstAccount} 
        mediaTypes={mediaTypesMap} 
        theme={theme}
        selectedAccounts={selectedAccounts}
        toggleTheme={toggleTheme}
      />
    )
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-palette-cream">
      {/* Main Content Area - Side by Side Layout */}
      <div className="flex-1 overflow-hidden relative">
        <div className="w-full h-full py-3 sm:py-4 md:py-6 lg:py-8">
          <div className={`flex items-stretch gap-6 h-full max-w-full relative transition-all duration-300 ${
            formWidth === 'collapsed' ? 'lg:justify-center' : ''
          }`}>
            {/* Left Column - Compose Form */}
            <div className={`transition-all duration-300 flex-shrink-0 flex flex-col ${
              formWidth === 'collapsed'
                ? 'hidden lg:block lg:w-0 lg:overflow-hidden lg:opacity-0 lg:min-w-0' 
                : formWidth === 'full'
                ? 'w-full'
                : 'w-full lg:w-1/2 lg:min-w-[400px]'
            }`}>
              <SimpleComposeForm
                campaigns={workspaceCampaigns}
                content={content}
                setContent={setContent}
                mediaFiles={mediaFiles}
                setMediaFiles={handleMediaFilesChange}
                selectedPlatforms={selectedPlatforms}
                setSelectedPlatforms={setSelectedPlatforms}
                publishMode={publishMode}
                scheduledDate={scheduledDate}
                setScheduledDate={setScheduledDate}
                scheduledTime={scheduledTime}
                setScheduledTime={setScheduledTime}
                onSuccess={handleSuccess}
                onSaveDraft={handleSaveDraft}
                isSavingDraft={isSaving}
                selectedCampaign={selectedCampaign}
                setSelectedCampaign={setSelectedCampaign}
                onPublishReady={handlePublishReady}
                hidePublishButton={false}
                onPublish={handlePublish || undefined}
                isPublishing={isPublishing}
                canPublish={canPublish}
                onPublishModeChange={setPublishMode}
                socialAccounts={socialAccounts}
                formWidth={formWidth}
                draftId={draftId}
                onDeleteDraft={handleDeleteDraft}
                onResetDraftId={handleResetDraftId}
                availableDrafts={availableDrafts}
                isLoadingDrafts={isLoadingDrafts}
                onLoadDraft={loadDraft}
                onShowDraftSelection={async () => {
                  await loadAvailableDrafts(false) // Use workspace context data for normal load
                  setShowDraftSelection(true)
                }}
                onHideDraftSelection={() => {
                  setShowDraftSelection(false)
                }}
                showDraftSelection={showDraftSelection}
              />
            </div>

            {/* Single Toggle Button - Split clickable areas */}
            {formWidth === 'half' && (
              <div className="hidden lg:flex items-center justify-center absolute left-[calc(50%-1.5rem)] top-1/2 -translate-y-1/2 z-20">
                <div className="relative h-10 w-10 rounded-full bg-white border-gray-300 shadow-lg overflow-hidden">
                  <button
                    onClick={() => setFormWidth('collapsed')}
                    className="absolute left-0 top-0 w-1/2 h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                    aria-label="Collapse form"
                    title="Collapse form"
                  >
                    <ChevronLeft className="h-5 w-5 text-gray-700" />
                  </button>
                  <button
                    onClick={() => setFormWidth('full')}
                    className="absolute right-0 top-0 w-1/2 h-full hover:bg-gray-50 transition-colors flex items-center justify-center border-l border-gray-300"
                    aria-label="Expand to full width"
                    title="Expand to full width"
                  >
                    <ChevronRight className="h-5 w-5 text-gray-700" />
                  </button>
                </div>
              </div>
            )}

            {formWidth === 'full' && (
              <div className="hidden lg:flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
                <div className="relative h-10 w-10 rounded-full bg-white border-gray-300 shadow-lg overflow-hidden">
                  <button
                    onClick={() => setFormWidth('half')}
                    className="absolute left-0 top-0 w-1/2 h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                    aria-label="Reduce to half width"
                    title="Reduce to half width"
                  >
                    <ChevronLeft className="h-5 w-5 text-gray-700" />
                  </button>
                  <div className="absolute right-0 top-0 w-1/2 h-full flex items-center justify-center border-l border-gray-300 opacity-50">
                    <ChevronRight className="h-5 w-5 text-gray-400" />
                  </div>
                </div>
              </div>
            )}

            {formWidth === 'collapsed' && (
              <div className="hidden lg:flex items-center justify-center fixed left-[calc(var(--sidebar-width,16rem)+1rem)] top-1/2 -translate-y-1/2 z-20 md:left-[calc(var(--sidebar-width,16rem)+1rem)]">
                <div className="relative h-10 w-10 rounded-full bg-white border-gray-300 shadow-lg overflow-hidden">
                  <div className="absolute left-0 top-0 w-1/2 h-full flex items-center justify-center opacity-50">
                    <ChevronLeft className="h-5 w-5 text-gray-400" />
                  </div>
                  <button
                    onClick={() => setFormWidth('half')}
                    className="absolute right-0 top-0 w-1/2 h-full hover:bg-gray-50 transition-colors flex items-center justify-center border-l border-gray-300"
                    aria-label="Expand form"
                    title="Expand form"
                  >
                    <ChevronRight className="h-5 w-5 text-gray-700" />
                  </button>
                </div>
              </div>
            )}

            {/* Right Column - Preview */}
            <div className={`hidden lg:block transition-all duration-300 ${
              formWidth === 'collapsed'
                ? 'w-full min-w-0 flex-1' 
                : formWidth === 'full'
                ? 'w-0 overflow-hidden opacity-0'
                : 'w-full lg:w-1/2 min-w-0 flex-1'
            }`}>
              <div>
                {socialAccountsLoading ? (
                  <div className={`${formWidth === 'collapsed' ? 'grid grid-cols-2 gap-6' : 'space-y-4'} animate-pulse`}>
                    <div className="h-4 bg-gray-200 rounded w-32"></div>
                    <div className="bg-white border border-gray-300 rounded-lg p-4">
                      <div className="flex gap-3">
                        <div className="w-12 h-12 bg-gray-200 rounded-full"></div>
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center gap-2">
                            <div className="h-4 bg-gray-200 rounded w-24"></div>
                            <div className="h-3 bg-gray-200 rounded w-20"></div>
                          </div>
                          <div className="space-y-2">
                            <div className="h-4 bg-gray-200 rounded w-full"></div>
                            <div className="h-4 bg-gray-200 rounded w-5/6"></div>
                            <div className="h-4 bg-gray-200 rounded w-4/6"></div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : selectedAccounts.length === 0 ? (
                  <div className="text-center text-gray-500 py-8">
                    <p className="text-sm">Select platforms to see preview</p>
                  </div>
                ) : (
                  <div className="flex justify-center">
                    {renderUnifiedPreview()}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}