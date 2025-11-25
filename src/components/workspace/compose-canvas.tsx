'use client'

import React from 'react'
import { FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { MediaFile } from '@/components/ui/media-upload'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { MediaPreviewDialog } from '@/components/posts/media-preview-dialog'
import { DateTimePicker } from './compose/date-time-picker'
import { PlatformSelector } from './compose/platform-selector'
import { PostContentEditor } from './compose/post-content-editor'
import { MediaCarousel } from './compose/media-carousel'
import { RefineSection } from './compose/refine-section'
import { ComposeActions } from './compose/compose-actions'
import { MobilePreview } from '@/components/posts/mobile-preview'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { 
  getPlatformSpecs,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'

interface ComposeCanvasProps {
  workspaceId: string
  campaignId?: string
  campaign?: Campaign | null
  reviewPosts: ScheduledPost[]
  scheduledPosts: ScheduledPost[]
  campaigns: Campaign[]
  socialAccounts: SocialAccount[]
  currentView: 'summary' | 'calendar' | 'post'
  selectedPostId: string | null
  onPostSelect: (postId: string | null) => void
  onViewChange: (view: 'summary' | 'calendar' | 'post') => void
  refreshPosts: () => Promise<void>
  user: { uid: string } | null
  // For compose page - pass the current draft post
  draftPost?: ScheduledPost | null
  onDraftUpdate?: (updates: Partial<ScheduledPost>) => Promise<void>
  // Compose page specific props
  mode?: 'compose' | 'review'
  availableDrafts?: ScheduledPost[]
  isLoadingDrafts?: boolean
  onLoadDraft?: (draft: ScheduledPost) => Promise<void>
  onShowDraftSelection?: () => void
  onHideDraftSelection?: () => void
  showDraftSelection?: boolean
  onSaveDraft?: () => Promise<void>
  isSavingDraft?: boolean
  onPostNow?: () => Promise<void>
  isPosting?: boolean
  onSchedule?: () => Promise<void>
  publishMode?: 'now' | 'schedule'
  scheduledDate?: string
  scheduledTime?: string
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  onScheduledDateChange?: (date: string) => void
  onScheduledTimeChange?: (time: string) => void
}

export function ComposeCanvas({
  workspaceId,
  campaignId,
  campaign,
  reviewPosts,
  scheduledPosts,
  campaigns,
  socialAccounts,
  currentView,
  selectedPostId,
  onPostSelect,
  onViewChange,
  refreshPosts,
  user,
  draftPost,
  onDraftUpdate,
  mode = 'review',
  availableDrafts = [],
  isLoadingDrafts = false,
  onLoadDraft,
  onShowDraftSelection,
  onHideDraftSelection,
  showDraftSelection = false,
  onSaveDraft,
  isSavingDraft = false,
  onPostNow,
  isPosting = false,
  onSchedule,
  publishMode = 'now',
  scheduledDate = '',
  scheduledTime = '',
  onPublishModeChange,
  onScheduledDateChange,
  onScheduledTimeChange,
}: ComposeCanvasProps) {
  // Use draftPost if provided, otherwise use selectedPostId to find post
  const post = draftPost || (selectedPostId ? reviewPosts.find(p => p.id === selectedPostId) : null)
  
  // In compose mode, use draftPost or create a default post
  const displayPost = mode === 'compose' 
    ? (draftPost || {
        id: 'draft-preview',
        workspaceId,
        ownerId: user?.uid || '',
        createdBy: user?.uid || '',
        updatedBy: user?.uid || '',
        createdAt: new Date(),
        updatedAt: new Date(),
        content: { text: '', mediaUrls: [], hashtags: [], mentions: [] },
        platforms: [],
        scheduledFor: new Date(),
        status: 'draft' as const,
        campaignId: null,
        platformStatus: {}
      } as ScheduledPost)
    : post
  
  // State management
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(displayPost || null)
  const [editContent, setEditContent] = React.useState(displayPost?.content?.text || '')
  const [editDate, setEditDate] = React.useState(displayPost ? displayPost.scheduledFor.toISOString().split('T')[0] : '')
  const [editTime, setEditTime] = React.useState(displayPost ? `${displayPost.scheduledFor.getHours().toString().padStart(2, '0')}:${displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')}` : '09:00')
  const [previewVisible, setPreviewVisible] = React.useState(true)
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  const [editPlatforms, setEditPlatforms] = React.useState<string[]>(displayPost?.platforms || [])
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>(displayPost?.content?.mediaUrls || [])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[] | null>(null)
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [refinementModes, setRefinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map())
  const [aiPrompts, setAiPrompts] = React.useState<Map<string, string>>(new Map())
  const [isGeneratingAI, setIsGeneratingAI] = React.useState<Map<string, boolean>>(new Map())

  // Helper function to check if image media is present
  const hasImageMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasImages = keptUrls.some(url => {
      // Extract path before query parameters for Firebase Storage URLs
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      // Also check if URL contains image extension anywhere (for Firebase Storage URLs)
      const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$)/i.test(url)
      return type === 'image' || hasImageExtension
    }) || newFiles.some(file => {
      return file.file.type.startsWith('image/')
    })
    
    return hasImages
  }, [])

  // Helper function to check if video media is present
  const hasVideoMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasVideos = keptUrls.some(url => {
      // Extract path before query parameters for Firebase Storage URLs
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      // Also check if URL contains video extension anywhere (for Firebase Storage URLs)
      const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$)/i.test(url)
      return type === 'video' || hasVideoExtension
    }) || newFiles.some(file => {
      return file.file.type.startsWith('video/')
    })
    
    return hasVideos
  }, [])

  // Check if a platform can be selected based on media requirements
  const canSelectPlatform = React.useCallback((platform: string, keptUrls: string[], newFiles: MediaFile[]): { canSelect: boolean; reason?: string } => {
    const specs = getPlatformSpecs(platform)
    if (!specs) {
      return { canSelect: true } // Unknown platform, allow selection
    }

    const requiredTypes = getRequiredMediaTypes(platform)
    if (requiredTypes.length === 0) {
      return { canSelect: true } // No media required
    }

    // Check what media we have
    const hasImage = hasImageMedia(keptUrls, newFiles)
    const hasVideo = hasVideoMedia(keptUrls, newFiles)

    // Pinterest requires image OR video (both types are marked as required, meaning either is acceptable)
    if (platform === 'pinterest') {
      if (!hasImage && !hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires an image or video to be attached`
        }
      }
    }

    // Instagram requires image OR video (both types are marked as required, meaning either is acceptable)
    if (platform === 'instagram') {
      if (!hasImage && !hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires an image or video to be attached`
        }
      }
    }

    // TikTok requires video only
    if (platform === 'tiktok') {
      if (!hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires a video to be attached`
        }
      }
    }

    // YouTube requires video only
    if (platform === 'youtube') {
      if (!hasVideo) {
        return {
          canSelect: false,
          reason: `${specs.displayName} requires a video to be attached`
        }
      }
    }

    return { canSelect: true }
  }, [hasImageMedia, hasVideoMedia])

  // Track previous media state to detect removals
  const prevMediaRef = React.useRef<{ urls: string[]; files: number }>({ urls: [], files: 0 })

  // Effect to remove incompatible platforms when media is detached
  React.useEffect(() => {
    if (mode !== 'compose' || editPlatforms.length === 0) return

    const currentUrls = keptMediaUrls.length
    const currentFiles = newMediaFiles.length
    const prevUrls = prevMediaRef.current.urls.length
    const prevFiles = prevMediaRef.current.files

    // Only check when media count decreases (media was removed)
    const mediaDecreased = currentUrls < prevUrls || currentFiles < prevFiles

    // Update ref for next comparison
    prevMediaRef.current = { urls: [...keptMediaUrls], files: currentFiles }

    // Only validate and remove platforms when media was actually removed
    if (!mediaDecreased && prevUrls > 0) return

    // Check each selected platform to see if it's still valid
    const incompatiblePlatforms: Array<{ id: string; platform: string; reason: string }> = []

    editPlatforms.forEach(platformOrId => {
      const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
      if (!account) return

      const validation = canSelectPlatform(account.platform, keptMediaUrls, newMediaFiles)
      if (!validation.canSelect) {
        incompatiblePlatforms.push({
          id: account.id,
          platform: account.platform,
          reason: validation.reason || `${account.platform} requires media`
        })
      }
    })

    // Remove incompatible platforms (only if media was removed)
    if (incompatiblePlatforms.length > 0 && mediaDecreased) {
      const removedIds = incompatiblePlatforms.map(p => p.id)
      setEditPlatforms(prev => prev.filter(p => !removedIds.includes(p)))

      // Show toast notifications for each removed platform
      incompatiblePlatforms.forEach(({ platform, reason }) => {
        const account = socialAccounts.find(acc => acc.platform === platform)
        const displayName = account?.accountName || platform
        toast.error(`${displayName} was removed: ${reason}`)
      })
    }
  }, [keptMediaUrls, newMediaFiles, editPlatforms, socialAccounts, canSelectPlatform, mode])

  // Get post text (platform-specific if available)
  const getPostText = React.useCallback((post: ScheduledPost): string => {
    const selectedValue = selectedPlatformForView.get(post.id)
    
    if (selectedValue) {
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      
      if (post.platformTexts && post.platformTexts[platformKey]) {
        return post.platformTexts[platformKey]
      }
      return post.content.text
    }
    
    if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
      const firstPlatform = Object.keys(post.platformTexts)[0]
      return post.platformTexts[firstPlatform] || post.content.text
    }
    
    return post.content.text
  }, [selectedPlatformForView, socialAccounts])

  // Initialize editing state when post changes (but not in compose mode when draftPost exists)
  React.useEffect(() => {
    // Skip this effect in compose mode - we handle it separately
    if (mode === 'compose') return
    
    if (displayPost) {
      setEditingPost(displayPost)
      const postText = getPostText(displayPost)
      setEditContent(postText)
      setEditDate(displayPost.scheduledFor.toISOString().split('T')[0])
      const hours = displayPost.scheduledFor.getHours().toString().padStart(2, '0')
      const minutes = displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')
      setEditTime(`${hours}:${minutes}`)
      setEditPlatforms(displayPost.platforms || [])
      setKeptMediaUrls(displayPost.content?.mediaUrls || [])
      
      // Initialize platform selection if post has platform-specific texts
      if (displayPost.platformTexts && Object.keys(displayPost.platformTexts).length > 0) {
        const firstPlatform = Object.keys(displayPost.platformTexts)[0]
        const firstAccount = displayPost.platforms.find(platformOrId => {
          const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
          return account && account.platform.toLowerCase() === firstPlatform
        })
        if (firstAccount) {
          setSelectedPlatformForView(prev => {
            const newMap = new Map(prev)
            if (!newMap.has(displayPost.id)) {
              newMap.set(displayPost.id, firstAccount)
            }
            return newMap
          })
        }
      }
    }
  }, [displayPost?.id, getPostText, socialAccounts, mode])

  // Sync editContent when platform selection changes for viewing platform-specific text
  React.useEffect(() => {
    if (!displayPost || !displayPost.platformTexts) return
    
    const selectedValue = selectedPlatformForView.get(displayPost.id)
    if (selectedValue) {
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      if (displayPost.platformTexts[platformKey]) {
        const platformText = displayPost.platformTexts[platformKey]
        setEditContent(platformText)
      }
    }
  }, [selectedPlatformForView, displayPost?.id, displayPost?.platformTexts, socialAccounts])

  // In compose mode, sync state with draftPost updates (but don't reset platforms when content changes)
  React.useEffect(() => {
    if (mode === 'compose' && draftPost) {
      // Only sync content if it's different (to avoid overwriting user input)
      const postText = getPostText(draftPost)
      if (postText !== editContent && !editContent) {
        setEditContent(postText)
      }
      
      // Only update platforms if they actually changed (not on every content update)
      // Use a ref or memoized comparison to avoid resetting when user is interacting
      const currentPlatformsStr = [...editPlatforms].sort().join(',')
      const draftPlatformsStr = [...(draftPost.platforms || [])].sort().join(',')
      if (currentPlatformsStr !== draftPlatformsStr && draftPlatformsStr.length > 0) {
        // Only update if draftPost has platforms and they're different
        setEditPlatforms(draftPost.platforms || [])
      } else if (currentPlatformsStr === '' && draftPlatformsStr.length > 0) {
        // Initialize if we have no platforms but draftPost does
        setEditPlatforms(draftPost.platforms || [])
      }
      
      // Only update media if it changed
      const currentMediaStr = [...keptMediaUrls].sort().join(',')
      const draftMediaStr = [...(draftPost.content?.mediaUrls || [])].sort().join(',')
      if (currentMediaStr !== draftMediaStr) {
        setKeptMediaUrls(draftPost.content?.mediaUrls || [])
      }
      
      if (draftPost.scheduledFor) {
        setEditDate(draftPost.scheduledFor.toISOString().split('T')[0])
        const hours = draftPost.scheduledFor.getHours().toString().padStart(2, '0')
        const minutes = draftPost.scheduledFor.getMinutes().toString().padStart(2, '0')
        setEditTime(`${hours}:${minutes}`)
      }
      
      // Initialize platform selection if draftPost has platform-specific texts
      if (draftPost.platformTexts && Object.keys(draftPost.platformTexts).length > 0) {
        const firstPlatform = Object.keys(draftPost.platformTexts)[0]
        const firstAccount = draftPost.platforms.find(platformOrId => {
          const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
          return account && account.platform.toLowerCase() === firstPlatform
        })
        if (firstAccount) {
          setSelectedPlatformForView(prev => {
            const newMap = new Map(prev)
            if (!newMap.has(draftPost.id)) {
              newMap.set(draftPost.id, firstAccount)
            }
            return newMap
          })
        }
      }
    }
  }, [mode, draftPost?.id, draftPost?.content?.mediaUrls?.join(','), draftPost?.platforms?.join(','), draftPost?.platformTexts, getPostText, socialAccounts])


  // Handle AI prompt submission
  const handleAIPrompt = async (postId: string, prompt: string) => {
    if (!user?.uid || !post) return

    setIsGeneratingAI(prev => {
      const newMap = new Map(prev)
      newMap.set(postId, true)
      return newMap
    })

    try {
      const refinementMode = refinementModes.get(postId) || 'text'
      const response = await fetch('/api/posts/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId,
          prompt,
          mode: refinementMode,
          userId: user.uid,
        }),
      })

      if (response.ok) {
        await refreshPosts()
        toast.success('Content refined successfully!')
        // Clear prompt
        setAiPrompts(prev => {
          const newMap = new Map(prev)
          newMap.delete(postId)
          return newMap
        })
      } else {
        const error = await response.json()
        toast.error(error.error || 'Failed to refine content')
      }
    } catch (error) {
      console.error('Error refining content:', error)
      toast.error('Failed to refine content')
    } finally {
      setIsGeneratingAI(prev => {
        const newMap = new Map(prev)
        newMap.set(postId, false)
        return newMap
      })
    }
  }

  // Handle date/time update
  const handleDateTimeUpdate = async (postId: string, date: string, time: string) => {
    if (!user?.uid || !post) return

    const [hours, minutes] = time.split(':')
    const scheduledFor = new Date(date)
    scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)

    try {
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId,
          scheduledFor: scheduledFor.toISOString(),
          userId: user.uid,
        }),
      })

      if (response.ok) {
        await refreshPosts()
        toast.success('Schedule updated')
      } else {
        toast.error('Failed to update schedule')
      }
    } catch (error) {
      console.error('Error updating schedule:', error)
      toast.error('Failed to update schedule')
    }
  }

  // If no post in review mode, show empty state
  // In compose mode, we always show the canvas even if draftPost is empty
  if (!displayPost && mode === 'review') {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center">
          <FileText className="h-12 w-12 mx-auto mb-4 text-gray-400" />
          <p className="text-sm">No post selected</p>
        </div>
      </div>
    )
  }

  // In compose mode, use keptMediaUrls or draftPost media, otherwise use post media
  const currentMediaUrls = mode === 'compose' 
    ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
    : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
        ? keptMediaUrls
        : (displayPost?.content?.mediaUrls || []))

  return (
    <div className="flex gap-0 items-start h-full">
      {/* Left Column: Post Card */}
      <div className={`transition-all duration-300 flex-1 min-w-0 ${
        previewVisible ? 'max-w-5xl' : 'w-full'
      }`}>
        <Card className="bg-white border border-gray-300">
          <CardContent className="p-6">
            <div className="space-y-4">
              {/* Date and Time Picker */}
              {mode === 'compose' && publishMode === 'schedule' && (
                <DateTimePicker
                  date={scheduledDate}
                  time={scheduledTime}
                  onDateChange={(date) => onScheduledDateChange?.(date)}
                  onTimeChange={(time) => onScheduledTimeChange?.(time)}
                  mode="compose"
                />
              )}
              
              {/* Date and Time Picker for Review Mode */}
              {mode === 'review' && post && (
                <DateTimePicker
                  date={editDate}
                  time={editTime}
                  onDateChange={setEditDate}
                  onTimeChange={setEditTime}
                  onDateTimeUpdate={(date, time) => {
                    if (post) {
                      handleDateTimeUpdate(post.id, date, time)
                    }
                  }}
                  mode="review"
                />
              )}

              {/* Target Platforms */}
              <PlatformSelector
                platforms={editPlatforms}
                socialAccounts={socialAccounts}
                displayPostId={displayPost?.id || draftPost?.id || 'draft-preview'}
                hasPlatformTexts={!!(displayPost?.platformTexts && Object.keys(displayPost.platformTexts).length > 0)}
                platformTexts={displayPost?.platformTexts}
                selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || draftPost?.id || 'draft-preview')}
                onPlatformSelect={(platformId) => {
                  const postId = displayPost?.id || draftPost?.id || 'draft-preview'
                  setSelectedPlatformForView(prev => {
                    const newMap = new Map(prev)
                    newMap.set(postId, platformId)
                    return newMap
                  })
                  // In compose mode, update the draft when platform is selected (for future platform-specific text support)
                  if (mode === 'compose' && onDraftUpdate && draftPost) {
                    // This allows the selection to persist
                  }
                }}
                onPlatformRemove={(platformOrId) => {
                  setEditPlatforms(prev => prev.filter(p => p !== platformOrId))
                }}
                onPlatformAdd={(platformId) => {
                  // Find the account to get platform name
                  const account = socialAccounts.find(acc => acc.id === platformId)
                  if (!account) {
                    setEditPlatforms(prev => [...prev, platformId])
                    return
                  }

                  // Validate platform can be selected based on media requirements
                  const validation = canSelectPlatform(account.platform, keptMediaUrls, newMediaFiles)
                  if (!validation.canSelect) {
                    toast.error(validation.reason || `Cannot select ${account.platform}`)
                    return
                  }

                  setEditPlatforms(prev => [...prev, platformId])
                }}
                showAvailablePlatforms={showAvailablePlatforms}
                onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
                canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, newMediaFiles)}
              />

              {/* Post Content */}
              <PostContentEditor
                content={editContent}
                onChange={(newValue) => {
                  setEditContent(newValue)
                  // Update draft if callback provided
                  if (onDraftUpdate && draftPost) {
                    // If post has platform-specific texts, update only the selected platform's text
                    let platformTexts: Record<string, string> | undefined
                    if (draftPost.platformTexts && Object.keys(draftPost.platformTexts).length > 0) {
                      const selectedValue = selectedPlatformForView.get(draftPost.id)
                      if (selectedValue) {
                        const account = socialAccounts.find(acc => acc.id === selectedValue)
                        const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
                        platformTexts = { ...draftPost.platformTexts }
                        platformTexts[platformKey] = newValue
                      }
                    }
                    
                    onDraftUpdate({ 
                      content: { ...draftPost.content, text: newValue, mediaUrls: currentMediaUrls },
                      platformTexts: platformTexts
                    })
                  }
                }}
                maxLength={3000}
                placeholder="Post content..."
              />

              {/* Media Carousel - Always show in compose mode, or when there's media */}
              {(mode === 'compose' || currentMediaUrls.length > 0 || newMediaFiles.length > 0) && (
                <MediaCarousel
                  mediaUrls={keptMediaUrls}
                  newMediaFiles={newMediaFiles}
                  onMediaUrlsChange={(urls) => {
                    setKeptMediaUrls(urls)
                    if (mode === 'compose' && onDraftUpdate && draftPost) {
                      onDraftUpdate({ 
                        content: { ...draftPost.content, mediaUrls: urls }
                      })
                    }
                  }}
                  onNewMediaFilesChange={setNewMediaFiles}
                  onMediaClick={(urls, index) => {
                    setSelectedMediaUrls(urls)
                    setSelectedMediaIndex(index)
                  }}
                  onAddMedia={() => setMediaSelectionDialogOpen(true)}
                  isEditing={true}
                  alwaysShow={mode === 'compose'}
                />
              )}

              {/* Refine Section */}
              {post && (
                <RefineSection
                  postId={post.id}
                  content={editContent}
                  mediaUrls={currentMediaUrls}
                  refinementMode={refinementModes.get(post.id) || 'text'}
                  aiPrompt={aiPrompts.get(post.id) || ''}
                  isGenerating={isGeneratingAI.get(post.id) || false}
                  onRefinementModeChange={(mode) => {
                    const newModes = new Map(refinementModes)
                    newModes.set(post.id, mode)
                    setRefinementModes(newModes)
                  }}
                  onPromptChange={(prompt) => {
                    const newPrompts = new Map(aiPrompts)
                    newPrompts.set(post.id, prompt)
                    setAiPrompts(newPrompts)
                  }}
                  onPromptSubmit={() => {
                    const prompt = aiPrompts.get(post.id) || ''
                    if (prompt.trim()) {
                      handleAIPrompt(post.id, prompt)
                    }
                  }}
                />
              )}

              {/* Compose Page Actions */}
              <ComposeActions
                mode={mode}
                publishMode={publishMode}
                scheduledDate={scheduledDate}
                scheduledTime={scheduledTime}
                isSavingDraft={isSavingDraft}
                isPosting={isPosting}
                previewTheme={previewTheme}
                onShowDraftSelection={onShowDraftSelection}
                onSaveDraft={onSaveDraft}
                onPostNow={onPostNow}
                onSchedule={onSchedule}
                onPublishModeChange={onPublishModeChange}
                onPreviewThemeChange={setPreviewTheme}
                isLoadingDrafts={isLoadingDrafts}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Right Column: Phone Preview */}
      {displayPost && (
        <MobilePreview
          post={mode === 'compose' ? {
            ...(draftPost || displayPost),
            content: {
              ...(draftPost || displayPost).content,
              text: editContent,
              mediaUrls: currentMediaUrls
            },
            platforms: editPlatforms.length > 0 ? editPlatforms : (draftPost?.platforms || displayPost.platforms || []),
            platformTexts: draftPost?.platformTexts || displayPost?.platformTexts
          } : displayPost}
          socialAccounts={socialAccounts}
          selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || '')}
          theme={previewTheme}
          onThemeChange={setPreviewTheme}
          isVisible={previewVisible}
          onToggleVisibility={() => setPreviewVisible(!previewVisible)}
        />
      )}

      {/* Media Selection Dialog */}
      <MediaSelectionDialog
        open={mediaSelectionDialogOpen}
        onOpenChange={setMediaSelectionDialogOpen}
        onSelectMedia={(newFiles) => {
          const existingMediaUrls: string[] = []
          const filesToUpload: MediaFile[] = []
          
          newFiles.forEach(file => {
            if (file.firebaseUrl) {
              // Existing workspace media - add to keptMediaUrls
              if (!keptMediaUrls.includes(file.firebaseUrl)) {
                existingMediaUrls.push(file.firebaseUrl)
              }
            } else if (file.preview) {
              // New file with preview - add to newMediaFiles
              filesToUpload.push(file)
            }
          })
          
          // Add existing workspace media URLs
          if (existingMediaUrls.length > 0) {
            const updatedUrls = [...keptMediaUrls, ...existingMediaUrls]
            setKeptMediaUrls(updatedUrls)
            // Update draft in compose mode
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              onDraftUpdate({ 
                content: { 
                  ...draftPost.content, 
                  mediaUrls: updatedUrls 
                } 
              })
            }
          }
          
          // Add new files to upload
          if (filesToUpload.length > 0) {
            setNewMediaFiles(prev => {
              const combined = [...prev, ...filesToUpload]
              // In compose mode, update draft with preview URLs
              if (mode === 'compose' && onDraftUpdate && draftPost) {
                const previewUrls = combined
                  .map(f => f.preview)
                  .filter((url): url is string => !!url && (url.startsWith('blob:') || url.startsWith('http')))
                onDraftUpdate({ 
                  content: { 
                    ...draftPost.content, 
                    mediaUrls: [...keptMediaUrls, ...previewUrls]
                  } 
                })
              }
              return combined
            })
          }
        }}
        workspaceId={workspaceId}
        selectedPlatforms={editPlatforms}
        socialAccounts={socialAccounts}
        existingMediaFiles={newMediaFiles}
        acceptTypes="image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*"
      />

      {/* Media Preview Dialog */}
      {selectedMediaUrls && selectedMediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={selectedMediaUrls}
          initialIndex={selectedMediaIndex}
          open={!!selectedMediaUrls}
          onOpenChange={(open) => !open && setSelectedMediaUrls(null)}
        />
      )}

      {/* Post Preview Dialog */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaign || undefined}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={async () => {
            if (!selectedPostForPreview) return
            toast.info('Please delete posts from the posts page')
          }}
        />
      )}

      {/* Draft Selection Dialog */}
      {mode === 'compose' && (
        <DraftSelectionDialog
          open={showDraftSelection}
          onOpenChange={(open) => {
            if (!open && onHideDraftSelection) {
              onHideDraftSelection()
            }
          }}
          drafts={availableDrafts}
          isLoading={isLoadingDrafts}
          onSelectDraft={(draft) => {
            if (onLoadDraft) {
              onLoadDraft(draft)
            }
            if (onHideDraftSelection) {
              onHideDraftSelection()
            }
          }}
        />
      )}

      <style jsx global>{`
        .post-textarea-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(156, 163, 175, 0.5) transparent;
          padding-right: 0 !important;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(156, 163, 175, 0.5);
          border-radius: 2px;
        }
        
        .post-textarea-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(156, 163, 175, 0.7);
        }
      `}</style>
    </div>
  )
}
