'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  FileText
} from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { SimpleComposeForm } from '@/components/forms/posts/simple-compose-form'
import { MediaFile } from '@/components/ui/media-upload'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  XPreview,
  LinkedInPreview,
  FacebookPreview,
  ThreadsPreview,
  GenericPreview,
  RedditPreview
} from '@/components/posts/platform-previews'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import Image from 'next/image'

export default function ComposePage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const { user } = useAuth()
  
  const { campaigns, currentWorkspace, refreshPosts } = useWorkspace()
  const { socialAccounts, loading: socialAccountsLoading } = useSocialAccounts()

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)

  // State for sidebar
  const [content, setContent] = useState('')
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [mediaUrls, setMediaUrls] = useState<string[]>([]) // Store Firebase Storage URLs
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('')
  const [selectedCampaign, setSelectedCampaign] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [handlePublish, setHandlePublish] = useState<(() => void) | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)
  const [canPublish, setCanPublish] = useState(false)
  
  // Memoize the callback to prevent recreating it on every render
  const handlePublishReady = useCallback((publishFn: () => void, publishing: boolean, canPublishState: boolean) => {
    setHandlePublish(() => publishFn)
    setIsPublishing(publishing)
    setCanPublish(canPublishState)
  }, [])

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
          
          // Load media URLs if they exist
          if (draftPost.content?.mediaUrls && draftPost.content.mediaUrls.length > 0) {
            setMediaUrls(draftPost.content.mediaUrls)
            // Create MediaFile objects with preview URLs
            const files: MediaFile[] = draftPost.content.mediaUrls.map((url) => ({
              file: new File([], url.split('/').pop() || 'media'), // Placeholder file for existing media
              preview: url,
              type: url.includes('video') ? 'video' : 'image',
              firebaseUrl: url // Store the Firebase URL
            }))
            setMediaFiles(files)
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
          }
        }
      } catch (error) {
        console.error('Error loading draft:', error)
      }
    }

    loadDraft()
  }, [user?.uid, workspaceId])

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
          mediaUrls: mediaUrls // Use the stored Firebase URLs
        },
        platforms: selectedPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads')[],
        scheduledFor,
        campaignId: selectedCampaign || null
      } as Partial<ScheduledPost>)
      
      setDraftId(id)
      toast.success('Draft saved successfully')
    } catch (error) {
      console.error('Error saving draft:', error)
      toast.error('Failed to save draft')
    } finally {
      setIsSaving(false)
    }
  }

  // Handle media file addition/removal - upload immediately to workspace media library
  const handleMediaFilesChange = useCallback(async (newFiles: MediaFile[]) => {
    if (!user?.uid || !workspaceId) {
      // Still update files even if user/auth not ready
      setMediaFiles(newFiles)
      return
    }

    // Find newly added files (files that weren't in the previous state)
    const newFilesToUpload = newFiles.filter(newFile => {
      // Check if this is a new file (not already uploaded)
      const isBlobUrl = newFile.preview.startsWith('blob:')
      const isNewFirebaseUrl = newFile.preview.startsWith('http') && 
                              newFile.preview.includes('firebasestorage.googleapis.com') &&
                              !mediaUrls.includes(newFile.preview)
      
      // Upload if it's a blob URL (new file) or a Firebase URL we haven't seen before
      return isBlobUrl || isNewFirebaseUrl
    })

    // Update URLs list - remove URLs that are no longer in the files
    const currentUrls = newFiles
      .filter(file => file.preview.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
      .map(file => file.preview)
    setMediaUrls(currentUrls)

    if (newFilesToUpload.length === 0) {
      // Just update state if no new files
      setMediaFiles(newFiles)
      return
    }

    try {
      toast.info(`Uploading ${newFilesToUpload.length} media file(s)...`)

      // Upload new files to workspace media library
      const uploadPromises = newFilesToUpload.map(async (mediaFile) => {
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
      
      // Update media URLs state - combine existing with new
      setMediaUrls(prev => {
        const existing = prev.filter(url => 
          newFiles.some(file => file.preview === url)
        )
        return [...existing, ...newUrls]
      })
      
      // Update media files with Firebase URLs
      const updatedFiles = newFiles.map((file) => {
        // Find if this file was just uploaded
        const uploadedIndex = newFilesToUpload.findIndex(nf => nf === file)
        if (uploadedIndex !== -1) {
          // Replace blob URL with Firebase URL
          return {
            ...file,
            preview: newUrls[uploadedIndex],
            firebaseUrl: newUrls[uploadedIndex]
          }
        }
        return file
      })
      
      setMediaFiles(updatedFiles)
      toast.success('Media uploaded and saved to library!')
    } catch (error) {
      console.error('Error uploading media:', error)
      toast.error('Failed to upload media files')
      // Still update files so user can see them, but they won't be saved
      setMediaFiles(newFiles)
    }
  }, [user?.uid, workspaceId, mediaUrls])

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

  // Create a temporary ScheduledPost for preview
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
      mediaUrls: mediaUrls,
      hashtags: [],
      mentions: []
    },
    platforms: selectedPlatforms.map(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      return account?.platform || 'x'
    }) as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord')[],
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

  // Get platform logo path
  const getPlatformLogo = (platform: string) => {
    switch (platform) {
      case 'linkedin':
        return '/linkedin-logo.svg'
      case 'x':
        return '/x-logo.svg'
      case 'facebook':
        return '/facebook-logo.svg'
      case 'threads':
        return '/threads-logo.webp'
      case 'youtube':
        return '/youtube-logo.svg'
      case 'instagram':
        return '/instagram-logo.png'
      case 'reddit':
        return '/reddit-logo.svg'
      case 'tiktok':
        return '/tiktok-logo.svg'
      case 'pinterest':
        return '/pinterest-logo.svg'
      case 'discord':
        return '/discord-logo.svg'
      default:
        return null
    }
  }

  // Get platform display name
  const getPlatformDisplayName = (platform: string) => {
    switch (platform) {
      case 'x':
        return 'X (Twitter)'
      case 'linkedin':
        return 'LinkedIn'
      case 'facebook':
        return 'Facebook'
      case 'threads':
        return 'Threads'
      case 'youtube':
        return 'YouTube'
      case 'instagram':
        return 'Instagram'
      case 'reddit':
        return 'Reddit'
      case 'tiktok':
        return 'TikTok'
      case 'pinterest':
        return 'Pinterest'
      case 'discord':
        return 'Discord'
      default:
        return platform
    }
  }

  // Render platform preview based on account platform
  const renderPlatformPreview = (account: typeof socialAccounts[0]) => {
    switch (account.platform) {
      case 'x':
        return <XPreview post={previewPost} account={account} />
      case 'linkedin':
        return <LinkedInPreview post={previewPost} account={account} />
      case 'facebook':
        return <FacebookPreview post={previewPost} account={account} />
      case 'threads':
        return <ThreadsPreview post={previewPost} account={account} />
      case 'reddit':
        return <RedditPreview post={previewPost} account={account} />
      default:
        return <GenericPreview post={previewPost} account={account} />
    }
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-palette-cream overflow-hidden md:ml-[var(--sidebar-width,16rem)]">
      {/* Header */}
      <div className="flex-shrink-0 border-b border-gray-200/50 bg-palette-cream p-3 sm:p-4 md:p-6">
        <div className="w-full px-3 sm:px-4 md:px-6 lg:px-8">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-palette-navy/5">
              <FileText className="w-6 h-6 sm:w-8 sm:h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-palette-navy tracking-tight">Compose</h1>
              <p className="text-palette-navy/60 text-sm sm:text-base md:text-lg">
                Create engaging content with AI assistance
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area - Side by Side Layout */}
      <div className="flex-1 overflow-hidden">
        <div className="w-full h-full p-3 sm:p-4 md:p-6 lg:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 h-full max-w-full">
            {/* Left Column - Compose Form */}
            <div className="overflow-y-auto">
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
              />
            </div>

            {/* Right Column - Preview */}
            <div className="hidden lg:block overflow-y-auto">
              <div className="p-6 sticky top-0">
                {socialAccountsLoading ? (
                  <div className="space-y-4 animate-pulse">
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
                  <div className="space-y-6">
                    {selectedAccounts.map((account) => {
                      const logoPath = getPlatformLogo(account.platform)
                      const displayName = getPlatformDisplayName(account.platform)
                      
                      return (
                        <div key={account.id} className="space-y-2">
                          <div className="flex items-center gap-2 mb-2">
                            {logoPath && (
                              <div className="w-5 h-5 flex items-center justify-center flex-shrink-0">
                                <Image
                                  src={logoPath}
                                  alt={displayName}
                                  width={20}
                                  height={20}
                                  className="object-contain w-full h-full"
                                />
                              </div>
                            )}
                            <h3 className="text-sm font-semibold text-gray-700">
                              {displayName}
                            </h3>
                          </div>
                          {renderPlatformPreview(account)}
                        </div>
                      )
                    })}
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