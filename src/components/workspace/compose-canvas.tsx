'use client'

import React from 'react'
import { FileText, Clock, Pencil, Image as ImageIcon, Send } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { MediaFile } from '@/components/ui/media-upload'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { PostContentEditor } from './compose/post-content-editor'
import { ValidationBar } from './compose/validation-bar'
import { MediaCarousel } from './compose/media-carousel'
import { ComposeSidebar } from './compose/compose-sidebar'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { TextSuggestionsView } from './compose/text-suggestions-view'
import {
  getPlatformSpecs,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import {
  validateTextForPlatform,
  PLATFORM_TEXT_LIMITS,
  Platform
} from '@/lib/platforms/common/text-validations'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { BrandDNA } from '@/types/database'
import { 
  createTextDiff, 
  consolidateChunks, 
  rebuildTextFromChunks, 
  hasPendingChanges,
  TextSuggestions 
} from '@/lib/text-refinement'

// Stable default values to prevent infinite re-render loops.
// Using `prop = {}` in destructuring creates a new object reference every render,
// which cascades through useMemo/useEffect dependency arrays.
const EMPTY_OBJECT = {} as Record<string, never>
const EMPTY_RECORD_STRING = {} as Record<string, string>
const EMPTY_TIKTOK_CONFIGS = {} as Record<string, { privacyLevel?: string; allowComments?: boolean }>
const EMPTY_REEL_CONFIGS = {} as Record<string, { postToGrid?: boolean }>
const EMPTY_POST_CONFIGS = {} as Record<string, { publishType?: 'timeline' | 'story' }>
const EMPTY_YOUTUBE_CONFIGS = {} as Record<string, { privacyStatus?: string }>
const EMPTY_X_COMMUNITY_CONFIGS = {} as Record<string, { communityId?: string; communityName?: string; shareWithFollowers?: boolean }>

interface ComposeCanvasProps {
  workspaceId: string
  reviewPosts: ScheduledPost[]
  scheduledPosts: ScheduledPost[]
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
  isGeneratingFromTopic?: boolean
  generatingFromTopicText?: string
  mode?: 'compose' | 'review'
  availableDrafts?: ScheduledPost[]
  isLoadingDrafts?: boolean
  onLoadDraft?: (draft: ScheduledPost) => Promise<void>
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
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
  // Pinterest board selection props
  pinterestBoardIds?: Record<string, string>
  onPinterestBoardChange?: (accountId: string, boardId: string) => void
  // Pinterest pin title props
  pinterestPinTitles?: Record<string, string>
  onPinterestPinTitleChange?: (accountId: string, pinTitle: string) => void
  // TikTok configuration props
  tiktokConfigs?: Record<string, { privacyLevel?: string; allowComments?: boolean }>
  onTiktokConfigChange?: (accountId: string, config: { privacyLevel?: string; allowComments?: boolean }) => void
  // Instagram Reel configuration props
  instagramReelConfigs?: Record<string, { postToGrid?: boolean }>
  onInstagramReelConfigChange?: (accountId: string, config: { postToGrid?: boolean }) => void
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }>
  onInstagramFacebookPostConfigChange?: (accountId: string, config: { publishType?: 'timeline' | 'story' }) => void
  // YouTube configuration props
  youtubeConfigs?: Record<string, { privacyStatus?: string }>
  onYoutubeConfigChange?: (accountId: string, config: { privacyStatus?: string }) => void
  // X Community configuration props
  xCommunityConfigs?: Record<string, { communityId?: string; communityName?: string; shareWithFollowers?: boolean }>
  onXCommunityConfigChange?: (accountId: string, config: { communityId?: string; communityName?: string; shareWithFollowers?: boolean }) => void
  // Platform optimization props
  platformTexts?: Record<string, string>
  onPlatformTextsChange?: (texts: Record<string, string>) => void
  activeTab?: string  // 'base' or platform name (lowercase)
  onActiveTabChange?: (tab: string) => void
  onAddPlatformTab?: (platformKey: string) => void
  onRemovePlatformTab?: (platformKey: string) => void
  isOptimizingPlatforms?: boolean
  // Content change callback (used by review page to sync autosave)
  onContentChange?: (content: string) => void
  // Validation change callback (used by review page to track validation state)
  onValidationChange?: (isValid: boolean) => void
  // Platform change callback (used by review page to sync platform selection for autosave)
  onPlatformsChange?: (platforms: string[]) => void
  // Platforms passed from parent (used in review mode to sync with parent state)
  platforms?: string[]
  // Whether the left sidebar (posts list) is collapsed
  leftSidebarCollapsed?: boolean
  // Force read-only mode (e.g. for scheduled posts in compose page)
  forceReadOnly?: boolean
  onUnschedule?: () => void
  // Incremented to force AI chat reset (e.g. on "New Post")
  chatResetKey?: number
}

export function ComposeCanvas({
  workspaceId,
  reviewPosts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  scheduledPosts: _scheduledPosts,
  socialAccounts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentView: _currentView,
  selectedPostId,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPostSelect: _onPostSelect,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onViewChange: _onViewChange,
  refreshPosts,
  user,
  draftPost,
  onDraftUpdate,
  isGeneratingFromTopic = false,
  generatingFromTopicText,
  mode = 'review',
  availableDrafts = [],
  isLoadingDrafts = false,
  onLoadDraft,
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
  composeMode,
  onComposeModeChange,
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
  // Pinterest board selection props
  pinterestBoardIds = EMPTY_OBJECT,
  onPinterestBoardChange,
  // Pinterest pin title props
  pinterestPinTitles = EMPTY_RECORD_STRING,
  onPinterestPinTitleChange,
  // TikTok configuration props
  tiktokConfigs = EMPTY_TIKTOK_CONFIGS,
  onTiktokConfigChange,
  // Instagram Reel configuration props
  instagramReelConfigs = EMPTY_REEL_CONFIGS,
  onInstagramReelConfigChange,
  // Instagram/Facebook Post configuration props
  instagramFacebookPostConfigs = EMPTY_POST_CONFIGS,
  onInstagramFacebookPostConfigChange,
  // YouTube configuration props
  youtubeConfigs = EMPTY_YOUTUBE_CONFIGS,
  onYoutubeConfigChange,
  // X Community configuration props
  xCommunityConfigs = EMPTY_X_COMMUNITY_CONFIGS,
  onXCommunityConfigChange,
  // Platform optimization props
  platformTexts = EMPTY_RECORD_STRING,
  onPlatformTextsChange,
  activeTab = 'base',
  onActiveTabChange,
  onAddPlatformTab,
  onRemovePlatformTab,
  isOptimizingPlatforms = false,
  onContentChange,
  onValidationChange,
  onPlatformsChange,
  platforms: platformsProp,
  leftSidebarCollapsed = false,
  forceReadOnly = false,
  onUnschedule,
  chatResetKey = 0,
}: ComposeCanvasProps) {
  const tMedia = useTranslations('compose.editor.media')
  const tToasts = useTranslations('toasts.common')
  const isSidebarCollapsed = true // Sidebar removed - always use expanded layout

  // Derive isPlatformOptimized from platformTexts
  const isPlatformOptimized = Object.keys(platformTexts).length > 0

  // Derive read-only state from review decision or forced (scheduled posts)
  const isReadOnly = reviewDecision != null || forceReadOnly
  
  // Use draftPost if provided, otherwise use selectedPostId to find post
  const post = draftPost || (selectedPostId ? reviewPosts.find(p => p.id === selectedPostId) : null)
  
  // In compose mode, use draftPost or create a default post
  const displayPost = React.useMemo(() => {
    return mode === 'compose' 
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
          platformStatus: {}
        } as ScheduledPost)
      : post
  }, [mode, draftPost, post, workspaceId, user?.uid])
  
  // State management
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(displayPost || null)
  const [editContent, setEditContent] = React.useState(displayPost?.content?.text || '')
  const [editDate, setEditDate] = React.useState(displayPost ? displayPost.scheduledFor.toISOString().split('T')[0] : '')
  const [editTime, setEditTime] = React.useState(displayPost ? `${displayPost.scheduledFor.getHours().toString().padStart(2, '0')}:${displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')}` : '09:00')
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [composeSidebarCollapsed, setComposeSidebarCollapsed] = React.useState(false)
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  // Convert platform names to account IDs for editPlatforms
  // In review mode, prefer using the platforms prop from parent (review page) as source of truth
  const initialPlatforms = React.useMemo(() => {
    // In review mode, use the platforms prop if provided (this is the source of truth from review page)
    if (mode === 'review' && platformsProp) {
      return platformsProp
    }
    // Otherwise compute from displayPost
    if (!displayPost?.platforms) return []
    return displayPost.platforms.map(platformName => {
      // Check if it's already an account ID
      const accountById = socialAccounts.find(a => a.id === platformName)
      if (accountById) return accountById.id
      // Otherwise find by platform name
      const accountByPlatform = socialAccounts.find(a => a.platform === platformName)
      return accountByPlatform?.id || platformName
    })
  }, [mode, platformsProp, displayPost?.platforms, socialAccounts])
  // In compose mode, we need local state. In review mode, we use the prop from review page.
  const [editPlatformsLocal, setEditPlatformsLocal] = React.useState<string[]>(initialPlatforms)

  // In review mode, use platformsProp directly (review page is source of truth)
  // In compose mode, use local state
  const editPlatforms = (mode === 'review' && platformsProp) ? platformsProp : editPlatformsLocal

  // Keep a ref to avoid stale closure in setEditPlatforms
  const editPlatformsRefLocal = React.useRef(editPlatforms)
  editPlatformsRefLocal.current = editPlatforms

  // Wrapper to update platforms - in review mode, only call onPlatformsChange
  // In compose mode, update local state
  // Uses ref for editPlatforms to keep callback identity stable
  const setEditPlatforms = React.useCallback((value: string[] | ((prev: string[]) => string[])) => {
    if (mode === 'review' && onPlatformsChange) {
      // In review mode, compute new value and pass to parent
      const newValue = typeof value === 'function' ? value(editPlatformsRefLocal.current) : value
      // Update ref immediately so subsequent calls in the same synchronous loop
      // (e.g. multiple onPlatformRemove calls during section switching) see the correct value
      editPlatformsRefLocal.current = newValue
      onPlatformsChange(newValue)
    } else {
      // In compose mode, update local state
      setEditPlatformsLocal(value)
    }
  }, [mode, onPlatformsChange])

  // Convert activeTab to activePlatformTab (account ID) for backward compatibility with internal logic
  // activeTab is 'base' or platform name (lowercase), but some internal logic expects account ID
  const activePlatformTab = React.useMemo(() => {
    if (activeTab === 'base') return null
    // Prefer accounts that are already in editPlatforms (the selected platforms for this post)
    // This ensures we pick the same account the sidebar uses in selectedAccounts
    const editPlatformSet = new Set(editPlatforms)
    const accountInPost = socialAccounts.find(acc =>
      acc.platform.toLowerCase() === activeTab && editPlatformSet.has(acc.id)
    )
    if (accountInPost) return accountInPost.id
    // Fallback: find any matching account
    const account = socialAccounts.find(acc => acc.platform.toLowerCase() === activeTab && acc.isActive)
      || socialAccounts.find(acc => acc.platform.toLowerCase() === activeTab)
    return account?.id || null
  }, [activeTab, socialAccounts, editPlatforms])

  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>(displayPost?.content?.mediaUrls || [])
  // Refs to access current values in useEffect without causing dependency issues
  const keptMediaUrlsRef = React.useRef(keptMediaUrls)

  // Sync editPlatformsLocal when initialPlatforms changes (only for compose mode)
  React.useEffect(() => {
    if (mode !== 'review') {
      setEditPlatformsLocal(initialPlatforms)
    }
  }, [initialPlatforms, mode])

  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[]>([])
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [mediaPreviewOpen, setMediaPreviewOpen] = React.useState(false)
  const [refinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map())
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [aiPrompts, setAiPrompts] = React.useState<Map<string, string>>(new Map())
  const [isGeneratingAI, setIsGeneratingAI] = React.useState<Map<string, boolean>>(new Map())
  const [selectedImageForRefinement, setSelectedImageForRefinement] = React.useState<Map<string, { original: string, refined?: string }>>(new Map()) // Post ID -> { original image URL, optional refined image URL }
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, TextSuggestions>>(new Map()) // Post ID -> text suggestions with diff chunks
  // Always-current refs — eliminates stale closure issues in callbacks.
  // Updated synchronously on every render, so reading .current in any
  // callback always returns the latest value regardless of useCallback recreation timing.
  const editContentRef = React.useRef(editContent)
  editContentRef.current = editContent
  const textSuggestionsRef = React.useRef(textSuggestions)
  textSuggestionsRef.current = textSuggestions
  const [isContentValid, setIsContentValid] = React.useState(true)
  const [platformValidations, setPlatformValidations] = React.useState<Record<string, boolean>>({})

  // Stable callback for validation changes - avoids infinite re-render loops
  // from inline arrow functions that create new references every render
  const onValidationChangeRef = React.useRef(onValidationChange)
  onValidationChangeRef.current = onValidationChange
  const handleValidationChange = React.useCallback((hasErrors: boolean) => {
    setIsContentValid(!hasErrors)
    onValidationChangeRef.current?.(!hasErrors)
  }, [])

  // Track which platforms are in the reels/shorts section
  // This is reported by ComposeActions which knows the user's section selection
  const [reelsPlatforms, setReelsPlatforms] = React.useState<string[]>([])

  // Stable callback for reels platforms changes
  const handleReelsPlatformsChange = React.useCallback((platforms: string[]) => {
    setReelsPlatforms(platforms)
  }, [])

  // Document-level paste listener — intercept pasted images from anywhere on the compose page
  const handleDocumentPaste = React.useCallback(async (e: ClipboardEvent) => {
    if (isReadOnly || !user?.uid || !workspaceId) return
    const items = e.clipboardData?.items
    if (!items) return
    const imageFiles: MediaFile[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          const ext = file.type.split('/')[1] || 'png'
          const name = `pasted-image-${Date.now()}-${i}.${ext}`
          const namedFile = new File([file], name, { type: file.type })
          imageFiles.push({
            file: namedFile,
            preview: URL.createObjectURL(file),
            type: 'image',
          })
        }
      }
    }
    if (imageFiles.length === 0) return
    e.preventDefault()
    try {
      toast.info(`Uploading ${imageFiles.length} pasted image(s)...`)
      const { getAuth: getAuthForUpload } = await import('firebase/auth')
      const authForUpload = getAuthForUpload()
      const uploadToken = await authForUpload.currentUser?.getIdToken()
      const uploadPromises = imageFiles.map(async (mediaFile) => {
        const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${uploadToken}`,
          },
          body: JSON.stringify({
            url: firebaseUrl,
            name: mediaFile.file.name,
            type: 'image',
            size: mediaFile.file.size,
            userId: user.uid,
            tags: ['compose'],
          })
        })
        URL.revokeObjectURL(mediaFile.preview)
        return firebaseUrl
      })
      const uploadedUrls = await Promise.all(uploadPromises)
      setKeptMediaUrls(prev => {
        const updated = [...prev, ...uploadedUrls]
        if (mode === 'compose' && onDraftUpdate && draftPost) {
          onDraftUpdate({ content: { ...draftPost.content, mediaUrls: updated } })
        }
        return updated
      })
      toast.success(`Uploaded ${uploadedUrls.length} pasted image(s)`)
    } catch (error) {
      console.error('Error uploading pasted images:', error)
      toast.error(tToasts('failedUploadMedia'))
    }
  }, [isReadOnly, user?.uid, workspaceId, mode, onDraftUpdate, draftPost, tToasts])

  React.useEffect(() => {
    document.addEventListener('paste', handleDocumentPaste)
    return () => document.removeEventListener('paste', handleDocumentPaste)
  }, [handleDocumentPaste])

  // Compute validation context for AI chat tab
  const aiChatValidationContext = React.useMemo(() => {
    // Determine which text to validate based on platform optimization mode
    let textToValidate = editContent
    let platformName: Platform | null = null

    if (isPlatformOptimized && activePlatformTab) {
      // Find the account to get the platform name
      const account = socialAccounts.find(acc => acc.id === activePlatformTab)
      if (account) {
        platformName = account.platform.toLowerCase() as Platform
        // Use platform-specific text if available, otherwise fall back to base content
        // platformTexts is keyed by platform name (lowercase), not account ID
        textToValidate = platformTexts[platformName] || editContent
      }
    } else if (editPlatforms.length > 0) {
      // In non-optimized mode, validate against the most restrictive platform
      // Find the platform with the smallest character limit
      let smallestLimit = Infinity
      for (const platformId of editPlatforms) {
        const account = socialAccounts.find(acc => acc.id === platformId)
        if (account) {
          const platform = account.platform.toLowerCase() as Platform
          const limit = PLATFORM_TEXT_LIMITS[platform]
          if (limit && limit < smallestLimit) {
            smallestLimit = limit
            platformName = platform
          }
        }
      }
    }

    if (!platformName) {
      return { errors: [], characterLimit: undefined }
    }

    const validation = validateTextForPlatform(platformName, textToValidate)
    const errors: string[] = []

    if (!validation.valid && validation.error) {
      errors.push(validation.error)
    }

    return {
      errors,
      characterLimit: validation.maxLength,
    }
  }, [editContent, isPlatformOptimized, activePlatformTab, platformTexts, editPlatforms, socialAccounts])

  // Helper function to check if video media is present
  const hasVideoMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasVideos = keptUrls.some(url => {
      if (!url) return false
      
      try {
        // Extract path before query parameters for Firebase Storage URLs
        const urlWithoutQuery = url.split('?')[0]
        
        // Decode URL-encoded path to properly detect file extensions
        // Firebase Storage URLs have encoded paths like: .../o/workspaces%2Fid%2Fmedia%2Ffile.mp4
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          // If decoding fails, use original URL
          decodedUrl = urlWithoutQuery
        }
        
        const type = detectMediaTypeFromPath(decodedUrl)
        // Also check if URL contains video extension anywhere (for Firebase Storage URLs)
        // Check both encoded and decoded versions
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
        return type === 'video' || hasVideoExtension
      } catch {
        // If URL parsing fails, check for video extensions in the raw URL
        return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
      }
    }) || newFiles.some(file => {
      // Check file.type property first (set when workspace media is selected)
      if (file.type === 'video') return true
      
      // Check file.file.type for local uploads
      if (file.file?.type?.startsWith('video/')) return true
      
      // Check firebaseUrl or preview URL for video detection (workspace media)
      const urlToCheck = file.firebaseUrl || file.preview
      if (urlToCheck && (urlToCheck.startsWith('http') || urlToCheck.startsWith('https'))) {
        try {
          const urlWithoutQuery = urlToCheck.split('?')[0]
          let decodedUrl = urlWithoutQuery
          try {
            decodedUrl = decodeURIComponent(urlWithoutQuery)
          } catch {
            decodedUrl = urlWithoutQuery
          }
          const type = detectMediaTypeFromPath(decodedUrl)
          const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlToCheck) ||
                                   /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl)
          return type === 'video' || hasVideoExtension
        } catch {
          return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlToCheck || '')
        }
      }
      
      return false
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
    const hasVideo = hasVideoMedia(keptUrls, newFiles)

    // Instagram and Pinterest are always selectable - validation bar will warn if media is missing
    if (platform === 'instagram' || platform === 'pinterest') {
      return { canSelect: true }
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
  }, [hasVideoMedia])

  // Update refs when state changes
  React.useEffect(() => {
    keptMediaUrlsRef.current = keptMediaUrls
  }, [keptMediaUrls])

  // Sync media state when draftPost changes in compose mode
  React.useEffect(() => {
    if (mode === 'compose') {
      const draftMediaUrls = draftPost?.content?.mediaUrls || []
      // Filter out blob URLs - they should be uploaded immediately, but handle legacy drafts
      const firebaseUrls = draftMediaUrls.filter(url => 
        !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
      )
      
      // Helper to normalize URLs for comparison (remove query params and fragments)
      const normalizeUrl = (url: string) => url.split('?')[0].split('#')[0]
      
      // Update keptMediaUrls with Firebase URLs from draft
      const currentKeptMediaUrls = keptMediaUrlsRef.current
      const normalizedKeptUrls = new Set(currentKeptMediaUrls.map(normalizeUrl))
      const updatedKeptMediaUrls = firebaseUrls.filter(url => {
        const normalized = normalizeUrl(url)
        return !normalizedKeptUrls.has(normalized)
      })
      
      if (updatedKeptMediaUrls.length > 0) {
        setKeptMediaUrls(prev => {
          const existingNormalized = new Set(prev.map(normalizeUrl))
          const newUrls = updatedKeptMediaUrls.filter(url => {
            const normalized = normalizeUrl(url)
            return !existingNormalized.has(normalized)
          })
          return [...prev, ...newUrls]
        })
      }
      
      // All media should be in keptMediaUrls as Firebase URLs
      // Legacy blob URLs in drafts are filtered out above
    }
  }, [mode, draftPost?.content?.mediaUrls, draftPost?.id])

  // Check if tab mode is enabled (callback provided for platform text changes)
  // This determines whether to use the new tab-based system or legacy platform viewing
  const isTabModeEnabled = !!onPlatformTextsChange

  // Get post text (platform-specific if available)
  // When tab mode is enabled (onPlatformTextsChange provided), always return base content
  // because the tab system handles platform-specific content separately
  const getPostText = React.useCallback((post: ScheduledPost): string => {
    // In tab mode, always return base content - platform texts are handled by tabs
    if (isTabModeEnabled) {
      return post.content.text
    }

    // Legacy mode: check for platform-specific text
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
  }, [selectedPlatformForView, socialAccounts, isTabModeEnabled])

  // Track which post ID we've initialized to avoid re-initializing on effect re-runs
  const initializedPostIdRef = React.useRef<string | null>(null)

  // Initialize editing state when post changes (but not in compose mode when draftPost exists)
  React.useEffect(() => {
    // Skip this effect in compose mode - we handle it separately
    if (mode === 'compose') return

    if (displayPost) {
      // Only fully initialize when switching to a different post
      // This prevents re-initializing (and overwriting user edits) when the effect
      // re-runs due to other dependency changes like getPostText
      const isNewPost = initializedPostIdRef.current !== displayPost.id

      if (isNewPost) {
        initializedPostIdRef.current = displayPost.id
        setEditingPost(displayPost)
        const postText = getPostText(displayPost)
        setEditContent(postText)
        setEditDate(displayPost.scheduledFor.toISOString().split('T')[0])
        const hours = displayPost.scheduledFor.getHours().toString().padStart(2, '0')
        const minutes = displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')
        setEditTime(`${hours}:${minutes}`)
        // In review mode, the review page is the source of truth for platforms
        // (via platformsProp). Don't overwrite — it may have cached edits
        // (e.g. a deselected platform) that displayPost hasn't reflected yet.
        if (mode !== 'review') {
          setEditPlatforms(displayPost.platforms || [])
        }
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
              // Return same reference if already set - prevents infinite loops
              if (prev.has(displayPost.id)) {
                return prev
              }
              const newMap = new Map(prev)
              newMap.set(displayPost.id, firstAccount)
              return newMap
            })
          }
        }
      }
    }
  }, [displayPost?.id, getPostText, socialAccounts, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync editContent when platform selection changes for viewing platform-specific text
  // Serialize the selected value for this post to avoid Map reference comparison issues
  const selectedPlatformValue = displayPost?.id ? selectedPlatformForView.get(displayPost.id) : undefined
  // Note: This effect is for legacy platform viewing (sidebar platform selection)
  // When using the tab-based platform optimization (onPlatformTextsChange is provided),
  // we should NOT update editContent based on selectedPlatformForView, as the tabs handle this
  React.useEffect(() => {
    // Skip this effect when tab-based platform optimization is enabled
    // This prevents the legacy effect from overwriting base content when tabs are cleared
    if (isTabModeEnabled) return
    if (!displayPost || !displayPost.platformTexts || !selectedPlatformValue) return

    const account = socialAccounts.find(acc => acc.id === selectedPlatformValue)
    const platformKey = account ? account.platform.toLowerCase() : selectedPlatformValue.toLowerCase()
    if (displayPost.platformTexts[platformKey]) {
      const platformText = displayPost.platformTexts[platformKey]
      setEditContent(platformText)
    }
  }, [selectedPlatformValue, displayPost?.id, socialAccounts.length, isTabModeEnabled]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync content changes back to parent (review page) for autosave
  React.useEffect(() => {
    if (mode === 'review' && onContentChange) {
      onContentChange(editContent)
    }
  }, [editContent, mode, onContentChange])

  // Track previous draftPost.id to detect when a new draft is loaded
  const prevDraftPostIdRef = React.useRef<string | undefined>(undefined)
  
  // Extract complex expressions for dependency array
  const draftPostMediaUrls = React.useMemo(() => 
    draftPost?.content?.mediaUrls?.join(',') || '', 
    [draftPost?.content?.mediaUrls]
  )
  const draftPostPlatforms = React.useMemo(() => 
    draftPost?.platforms?.join(',') || '', 
    [draftPost?.platforms]
  )
  
  // In compose mode, sync state with draftPost updates (but don't reset platforms when content changes)
  React.useEffect(() => {
    if (mode === 'compose' && draftPost) {
      const postText = getPostText(draftPost)
      const isNewDraft = prevDraftPostIdRef.current !== draftPost.id
      
      // Always sync content when loading a new draft (draftPost.id changed)
      // Also sync if postText is empty (draft was cleared after posting) to clear editContent
      // Otherwise, only sync if editContent is empty (to avoid overwriting user input)
      if (isNewDraft || (postText !== editContent && (!editContent || !postText))) {
        setEditContent(postText)
        prevDraftPostIdRef.current = draftPost.id
      }
      
      // Only sync platforms when loading a new draft (draftPost.id changed)
      // Don't sync on every draftPost update to avoid overwriting user selections
      // When user selects platforms, they flow: editPlatforms -> onDraftUpdate -> selectedPlatforms -> draftPostForCanvas
      // We only need to sync back when loading a saved draft
      if (isNewDraft) {
        // draftPost.platforms can contain either account IDs (from draftPostForCanvas) or platform names (from saved drafts)
        const draftPlatformAccountIds: string[] = []
        const usedAccountIds = new Set<string>()
        
        draftPost.platforms?.forEach(platformOrId => {
          // First check if it's already an account ID (from draftPostForCanvas)
          const accountById = socialAccounts.find(a => a.id === platformOrId && a.isActive)
          if (accountById && !usedAccountIds.has(accountById.id)) {
            draftPlatformAccountIds.push(accountById.id)
            usedAccountIds.add(accountById.id)
            return
          }
          
          // Otherwise it's a platform name from a saved draft - find ALL accounts with this platform name
          const accountsForPlatform = socialAccounts.filter(a => 
            a.platform === platformOrId && a.isActive && !usedAccountIds.has(a.id)
          )
          accountsForPlatform.forEach(account => {
            draftPlatformAccountIds.push(account.id)
            usedAccountIds.add(account.id)
          })
        })
        
        setEditPlatforms(draftPlatformAccountIds)
      }
      
      // Always update media when loading a new draft, otherwise only if it changed
      // Include both Firebase URLs (http/https) and blob URLs (temporary local uploads like AI-generated images)
      const draftMediaUrls = (draftPost.content?.mediaUrls || []).filter(url =>
        url.startsWith('blob:') || url.startsWith('http') || url.startsWith('https')
      )
      const currentMediaStr = [...keptMediaUrls].sort().join(',')
      const draftMediaStr = [...draftMediaUrls].sort().join(',')
      if (isNewDraft || currentMediaStr !== draftMediaStr) {
        setKeptMediaUrls(draftMediaUrls)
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
          // Defer state update to avoid React warning about updating during render
          setTimeout(() => {
            setSelectedPlatformForView(prev => {
              // Return same reference if already set - prevents infinite loops
              if (prev.has(draftPost.id)) {
                return prev
              }
              const newMap = new Map(prev)
              newMap.set(draftPost.id, firstAccount)
              return newMap
            })
          }, 0)
        }
      }
    }
  }, [mode, draftPost, draftPostMediaUrls, draftPostPlatforms, draftPost?.platformTexts, editContent, keptMediaUrls, getPostText, socialAccounts, setEditPlatforms])

  // Helper function to convert image URL to base64
  const imageUrlToBase64 = React.useCallback(async (imageUrl: string): Promise<string> => {
    try {
      const blobToBase64 = (blob: Blob): Promise<string> => {
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            if (!reader.result || typeof reader.result !== 'string') {
              reject(new Error('FileReader returned invalid result'))
              return
            }
            const base64String = reader.result
            const base64 = base64String.includes(',') ? base64String.split(',')[1] : base64String
            if (!base64 || base64.length === 0) {
              reject(new Error('Empty base64 string after processing'))
              return
            }
            resolve(base64)
          }
          reader.onerror = (error) => {
            reject(new Error(`FileReader error: ${error}`))
          }
          reader.readAsDataURL(blob)
        })
      }

      if (imageUrl.startsWith('blob:')) {
        const response = await fetch(imageUrl)
        if (!response.ok) {
          throw new Error(`Failed to fetch blob URL: ${response.statusText}`)
        }
        const blob = await response.blob()
        return await blobToBase64(blob)
      }

      if (imageUrl.includes('firebasestorage.googleapis.com')) {
        const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(imageUrl)}`
        const response = await fetch(proxyUrl)
        if (!response.ok) {
          throw new Error(`Failed to fetch image via proxy: ${response.statusText}`)
        }
        const blob = await response.blob()
        return await blobToBase64(blob)
      }

      const response = await fetch(imageUrl)
      if (!response.ok) {
        throw new Error(`Failed to fetch image: ${response.statusText}`)
      }
      const blob = await response.blob()
      return await blobToBase64(blob)
    } catch (error) {
      console.error('Error converting image to base64:', error)
      throw error
    }
  }, [])

  // Helper function to process base64 image
  const processBase64Image = React.useCallback((base64Data: string, mimeType: string): MediaFile => {
    const byteCharacters = atob(base64Data)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const byteArray = new Uint8Array(byteNumbers)
    const blob = new Blob([byteArray], { type: mimeType })
    const file = new File([blob], `refined-image.${mimeType.split('/')[1] || 'png'}`, { type: mimeType })
    const preview = URL.createObjectURL(blob)
    
    return {
      file,
      preview,
      type: 'image',
    }
  }, [])

  // Handle AI prompt submission
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleAIPrompt = async (postId: string, prompt: string) => {
    if (!user?.uid || !workspaceId) return

    setIsGeneratingAI(prev => {
      const newMap = new Map(prev)
      newMap.set(postId, true)
      return newMap
    })

    try {
      // Get brand DNA
      let brandDna: BrandDNA | null = null
      try {
        const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${workspaceId}`)
        if (brandDnaDoc.exists()) {
          brandDna = brandDnaDoc.data() as BrandDNA
        } else {
          brandDna = {
            workspaceId,
            brandIdentity: {
              brandName: 'Brand'
            },
            contentGuidelines: {}
          }
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
        brandDna = {
          workspaceId,
          brandIdentity: {
            brandName: 'Brand'
          },
          contentGuidelines: {}
        }
      }

      const brandName = brandDna?.brandIdentity?.brandName || 'Brand'
      const postText = editContent
      const refinementMode = refinementModes.get(postId) || 'text'

      // Always treat as refinement - no distinction between create and refine
      // If there's no existing content, use empty string and the prompt as refinement instructions
      const refineText = refinementMode === 'text'
      const refineImage = refinementMode === 'image'

      let refinedText = postText
      let newMediaFile: MediaFile | undefined

      // Only refine text if NOT in image refinement mode
      // When in image refinement mode, skip text refinement entirely
      if (refineText && !refineImage) {
        // All media should already be Firebase URLs (uploaded immediately when selected)
        const uniqueMediaUrls = Array.from(new Set(
          currentMediaUrls.filter(Boolean)
        ))
        
        console.log('📎 Collecting media URLs for text refinement/generation:', {
          currentMediaUrls: currentMediaUrls.length,
          keptMediaUrls: keptMediaUrls.length,
          totalMediaUrls: uniqueMediaUrls.length,
          urls: uniqueMediaUrls,
          hasPrompt: !!prompt,
          existingContentLength: postText.length
        })
        
        // Get Firebase auth token
        if (!user?.uid) {
          throw new Error('Not authenticated');
        }
        
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();

        if (!token) {
          throw new Error('Not authenticated');
        }

        // Always pass as refinement - use existingContent (even if empty) and refinementPrompt
        const response = await fetch('/api/ai/generate-text', {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId,
            brandName,
            existingContent: postText || '', // Always pass, even if empty
            refinementPrompt: prompt || 'Create engaging social media content', // Always pass prompt
            userPrompt: prompt, // User prompt takes highest priority
            format: ['Text-only'],
            mediaUrls: uniqueMediaUrls.length > 0 ? uniqueMediaUrls : undefined,
          }),
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || errorData.details || 'Failed to refine text')
        }

        const result = await response.json()
        if (result.success && result.content) {
          refinedText = result.content
        } else {
          throw new Error('No content generated')
        }
      }

      // Generate image - works with or without a reference image
      if (refineImage) {
        const imageSelection = selectedImageForRefinement.get(postId)
        const selectedImageUrl = imageSelection?.original
        const hasReferenceImage = !!selectedImageUrl

        try {
          let existingImageBase64: string | undefined
          let existingImageMimeType = 'image/png'

          // Only convert image to base64 if one is explicitly selected (for reference-based generation)
          if (hasReferenceImage) {
            try {
              existingImageBase64 = await imageUrlToBase64(selectedImageUrl)
              if (selectedImageUrl.includes('.jpg') || selectedImageUrl.includes('.jpeg')) {
                existingImageMimeType = 'image/jpeg'
              } else if (selectedImageUrl.includes('.png')) {
                existingImageMimeType = 'image/png'
              } else if (selectedImageUrl.includes('.webp')) {
                existingImageMimeType = 'image/webp'
              }
            } catch (error) {
              console.error('Error converting image to base64:', error)
              toast.error(`Failed to process reference image: ${error instanceof Error ? error.message : 'Unknown error'}. Generating new image without reference instead.`)
              // Continue without existing image - will generate new image based only on prompt
            }
          }

          // Generate image based on user prompt
          // If reference image is selected: generate new image based on prompt + reference image
          // If no reference image: generate new image based only on prompt
          if (!user?.uid) {
            throw new Error('Not authenticated')
          }
          const { getAuth } = await import('firebase/auth')
          const auth = getAuth()
          const imageToken = await auth.currentUser?.getIdToken()
          if (!imageToken) {
            throw new Error('Not authenticated')
          }
          const imageResponse = await fetch('/api/ai/generate-image', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${imageToken}`,
            },
            body: JSON.stringify({
              workspaceId,
              brandName,
              // Use postText if available, otherwise use prompt
              postText: postText || prompt || 'Generate an image',
              // Only include refinementPrompt and existingImageBase64 if a reference image is selected
              refinementPrompt: hasReferenceImage && existingImageBase64 ? prompt : undefined,
              existingImageBase64: hasReferenceImage && existingImageBase64 ? existingImageBase64 : undefined,
              existingImageMimeType: hasReferenceImage && existingImageBase64 ? existingImageMimeType : undefined,
            }),
          })

          if (!imageResponse.ok) {
            const errorData = await imageResponse.json()
            throw new Error(errorData.error || errorData.details || 'Failed to refine image')
          }

          const imageResult = await imageResponse.json()
          if (imageResult.success && imageResult.image?.base64Data) {
            newMediaFile = processBase64Image(imageResult.image.base64Data, imageResult.image.mimeType || 'image/png')
          } else {
            throw new Error('No image generated')
          }
        } catch (error) {
          console.error('Error generating/refining image:', error)
          toast.error(`Image generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
        }
      }

      // Handle text generation/refinement
      if (refineText && !refineImage && refinedText) {
        const originalText = postText || ''
        
        // If generating new content (empty post), apply directly
        // If refining existing content, show as suggestions for review
        if (!originalText.trim() && mode === 'compose' && onDraftUpdate && draftPost) {
          // Directly apply generated content when starting from scratch
          try {
            await onDraftUpdate({
              content: { ...draftPost.content, text: refinedText.trim() }
            })
            
            // Clear prompt
            setAiPrompts(prev => {
              const newMap = new Map(prev)
              newMap.delete(postId)
              return newMap
            })
            
            toast.success('Content generated successfully!')
          } catch (error) {
            console.error('Error applying generated content:', error)
            toast.error(tToasts('failedApplyGenerated'))
          }
        } else {
          // Refining existing content - show as suggestions
          const chunks = createTextDiff(originalText, refinedText)
          
          // Get the selected platform to scope suggestions to that platform only
          const selectedValue = selectedPlatformForView.get(postId)
          const account = selectedValue ? socialAccounts.find(acc => acc.id === selectedValue) : null
          const platformKey = account ? account.platform.toLowerCase() : (selectedValue ? selectedValue.toLowerCase() : null)
          
          const suggestionsData: TextSuggestions = {
            original: originalText,
            refined: refinedText,
            chunks,
            platformKey: platformKey || undefined
          }
          
          setTextSuggestions(prev => {
            const newMap = new Map(prev)
            newMap.set(postId, suggestionsData)
            return newMap
          })
          
          // Clear prompt
          setAiPrompts(prev => {
            const newMap = new Map(prev)
            newMap.delete(postId)
            return newMap
          })
          
          toast.success('Content suggestions generated! Review and accept or reject changes.')
        }
      }

      // Clear prompt after image refinement (if not already cleared by text refinement)
      if (refineImage && !refineText) {
        setAiPrompts(prev => {
          const newMap = new Map(prev)
          newMap.delete(postId)
          return newMap
        })
      }

      // Upload and add refined image
      if (newMediaFile) {
        try {
          const uploadedUrl = await StorageService.uploadWorkspaceMedia(workspaceId, newMediaFile.file)

          let fileType: 'image' | 'video' | 'other' = 'other'
          if (newMediaFile.file.type.startsWith('image/')) {
            fileType = 'image'
          } else if (newMediaFile.file.type.startsWith('video/')) {
            fileType = 'video'
          }

          const { getAuth: getAuthForMedia } = await import('firebase/auth')
          const authForMedia = getAuthForMedia()
          const mediaToken = await authForMedia.currentUser?.getIdToken()
          await fetch(`/api/workspace/${workspaceId}/media`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${mediaToken}`,
            },
            body: JSON.stringify({
              url: uploadedUrl,
              name: newMediaFile.file.name,
              type: fileType,
              size: newMediaFile.file.size,
              userId: user.uid,
              tags: ['compose', 'ai-generated']
            })
          })

          // Store refined image in state
          if (refineImage) {
            const imageSelection = selectedImageForRefinement.get(postId)
            if (imageSelection) {
              const newSelection = new Map(selectedImageForRefinement)
              newSelection.set(postId, { ...imageSelection, refined: uploadedUrl })
              setSelectedImageForRefinement(newSelection)
            }
            
            // Add refined image to keptMediaUrls
            const selectedImageUrl = imageSelection?.original
            const updatedUrls = (() => {
              const prev = keptMediaUrls
              const selectedIndex = selectedImageUrl ? prev.indexOf(selectedImageUrl) : -1
              if (selectedIndex >= 0) {
                const newUrls = [...prev]
                newUrls.splice(selectedIndex + 1, 0, uploadedUrl)
                return newUrls
              } else {
                return [...prev, uploadedUrl]
              }
            })()
            
            setKeptMediaUrls(updatedUrls)

            // Update draft if in compose mode
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              await onDraftUpdate({
                content: { ...draftPost.content, mediaUrls: updatedUrls }
              })
            } else if (mode === 'review' && post) {
              // In review mode, save the refined image to the post via API
              try {
                const { getAuth } = await import('firebase/auth')
                const auth = getAuth()
                const updateToken = await auth.currentUser?.getIdToken()
                const response = await fetch('/api/posts/update', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${updateToken}`,
                  },
                  body: JSON.stringify({
                    postId: post.id,
                    content: {
                      ...post.content,
                      mediaUrls: updatedUrls
                    },
                    userId: user?.uid
                  })
                })

                if (response.ok) {
                  await refreshPosts()
                } else {
                  console.error('Failed to save refined image to post')
                }
              } catch (error) {
                console.error('Error saving refined image to post:', error)
              }
            }
          } else {
            // Add new image normally (either refined or newly generated)
            const updatedUrls = [uploadedUrl, ...keptMediaUrls]
            setKeptMediaUrls(updatedUrls)
            
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              await onDraftUpdate({
                content: { ...draftPost.content, mediaUrls: updatedUrls }
              })
            } else if (mode === 'review' && post) {
              // In review mode, save the new image to the post via API
              try {
                const { getAuth } = await import('firebase/auth')
                const auth = getAuth()
                const updateToken = await auth.currentUser?.getIdToken()
                const response = await fetch('/api/posts/update', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${updateToken}`,
                  },
                  body: JSON.stringify({
                    postId: post.id,
                    content: {
                      ...post.content,
                      mediaUrls: updatedUrls
                    },
                    userId: user?.uid
                  })
                })

                if (response.ok) {
                  await refreshPosts()
                } else {
                  console.error('Failed to save image to post')
                }
              } catch (error) {
                console.error('Error saving image to post:', error)
              }
            }
          }
          
          // Show success message for image refinement
          if (refineImage) {
            toast.success(tToasts('imageRefined'))
          }

          // Clean up blob URL if it exists
          if (newMediaFile.preview && newMediaFile.preview.startsWith('blob:')) {
            URL.revokeObjectURL(newMediaFile.preview)
          }
        } catch (uploadError) {
          console.error('Error uploading refined image:', uploadError)
          toast.error(`Failed to upload refined image: ${uploadError instanceof Error ? uploadError.message : 'Unknown error'}`)
        }
      }

      if (mode === 'review' && !newMediaFile) {
        // Only refresh if no new image was added (image refresh happens above)
        await refreshPosts()
      }
    } catch (error) {
      console.error('Error refining content:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to refine content')
    } finally {
      setIsGeneratingAI(prev => {
        const newMap = new Map(prev)
        newMap.set(postId, false)
        return newMap
      })
    }
  }

  // Handle accept all changes
  const handleAcceptAll = React.useCallback(async (postId: string) => {
    // Read from ref to guarantee latest value, avoiding stale closure issues
    // where textSuggestions in the closure may not have the entry yet
    const suggestions = textSuggestionsRef.current.get(postId) || textSuggestions.get(postId)
    if (!suggestions) return

    // Use the refined text directly - this is the AI-generated suggestion
    // More reliable than rebuilding from chunks which can have edge cases
    const finalText = suggestions.refined

    // Check if this was a platform-optimized suggestion
    const platformContext = suggestions.platformOptimizationContext

    if (platformContext?.isPlatformOptimized && platformContext.activePlatformTab && onPlatformTextsChange) {
      // Update the platform-specific text instead of base content
      // Platform texts are handled by the parent component, no need to save draft here
      const updatedPlatformTexts = {
        ...platformTexts,
        [platformContext.activePlatformTab]: finalText.trim()
      }
      onPlatformTextsChange(updatedPlatformTexts)

      // Clear suggestions and return (platform text changes handled by parent)
      setTextSuggestions(prev => {
        const newMap = new Map(prev)
        newMap.delete(postId)
        return newMap
      })
      return
    }

    // Update editContent immediately (base content)
    setEditContent(finalText.trim())
    // Immediately update ref so subsequent refinements use the correct base text
    editContentRef.current = finalText.trim()

    // Clear suggestions (both state and ref to prevent stale reads)
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.delete(postId)
      return newMap
    })
    const clearedRef = new Map(textSuggestionsRef.current)
    clearedRef.delete(postId)
    textSuggestionsRef.current = clearedRef

    // Get current media URLs
    const mediaUrls = mode === 'compose'
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))

    // Update draft if in compose mode (base content only)
    if (mode === 'compose' && onDraftUpdate && draftPost) {
      try {
        await onDraftUpdate({
          content: { ...draftPost.content, text: finalText.trim() }
        })
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error('Failed to save changes')
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        const { getAuth } = await import('firebase/auth')
        const auth = getAuth()
        const updateToken = await auth.currentUser?.getIdToken()
        const response = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${updateToken}`,
          },
          body: JSON.stringify({
            postId,
            content: {
              text: finalText.trim(),
              mediaUrls: mediaUrls
            },
            textSuggestions: null,
            userId: user?.uid
          })
        })

        if (response.ok) {
          await refreshPosts()
        } else {
          toast.error(tToasts('failedApplyChanges'))
        }
      } catch (error) {
        console.error('Error applying changes:', error)
        toast.error(tToasts('failedApplyChanges'))
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, tToasts, onPlatformTextsChange, platformTexts])

  // Handle discard all changes
  const handleDiscardAll = React.useCallback(async (postId: string) => {
    // Read from ref to guarantee latest value, avoiding stale closure issues
    const suggestions = textSuggestionsRef.current.get(postId) || textSuggestions.get(postId)
    if (!suggestions) return

    // Get original text that was captured when the suggestion was first created
    const originalText = suggestions.original

    // Check if this was a platform-optimized suggestion
    const platformContext = suggestions.platformOptimizationContext

    // Clear suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.delete(postId)
      return newMap
    })

    if (platformContext?.isPlatformOptimized && platformContext.activePlatformTab && onPlatformTextsChange) {
      // Restore the platform-specific text to original
      // Platform texts are handled by the parent component, no need to save draft here
      const updatedPlatformTexts = {
        ...platformTexts,
        [platformContext.activePlatformTab]: originalText
      }
      onPlatformTextsChange(updatedPlatformTexts)
      return // Platform text changes are handled by parent, skip draft save
    }

    // Restore original text (base content)
    setEditContent(originalText)

    // Get current media URLs
    const mediaUrls = mode === 'compose'
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))

    // Update draft if in compose mode (base content only)
    if (mode === 'compose' && onDraftUpdate && draftPost) {
      try {
        await onDraftUpdate({
          content: { ...draftPost.content, text: originalText.trim() }
        })
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error(tToasts('failedDiscardChanges'))
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        const { getAuth } = await import('firebase/auth')
        const auth = getAuth()
        const updateToken = await auth.currentUser?.getIdToken()
        const response = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${updateToken}`,
          },
          body: JSON.stringify({
            postId,
            content: {
              text: originalText.trim(),
              mediaUrls: mediaUrls
            },
            textSuggestions: null,
            userId: user?.uid
          })
        })

        if (response.ok) {
          await refreshPosts()
        } else {
          toast.error(tToasts('failedDiscardChanges'))
        }
      } catch (error) {
        console.error('Error discarding changes:', error)
        toast.error(tToasts('failedDiscardChanges'))
      }
    }
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, tToasts, onPlatformTextsChange, platformTexts])

  // Handle media updates from AI chat (image generation)
  const handleMediaUpdate = React.useCallback((mediaUrls: string[]) => {
    setKeptMediaUrls(mediaUrls)
    
    // Update draft if in compose mode
    if (mode === 'compose' && onDraftUpdate && draftPost) {
      onDraftUpdate({
        ...draftPost,
        content: {
          ...draftPost.content,
          mediaUrls: mediaUrls,
        },
      })
    }
  }, [mode, draftPost, onDraftUpdate])

  // Handle accepting AI chat suggestions
  // Create suggestions to show them, but editor always remains editable
  const handleAcceptAISuggestionCallCountRef = React.useRef(0);
  
  const handleAcceptAISuggestion = React.useCallback(async (text: string) => {
    handleAcceptAISuggestionCallCountRef.current += 1;

    const postId = displayPost?.id || draftPost?.id || 'draft-preview'
    const trimmedText = text.trim()

    // Convert account ID to platform name for platformTexts lookup
    // activePlatformTab is an account ID, but platformTexts is keyed by platform name (lowercase)
    const activeAccount = activePlatformTab
      ? socialAccounts.find(acc => acc.id === activePlatformTab)
      : null
    const activePlatformKey = activeAccount?.platform.toLowerCase()

    // Determine the original text — always use what's currently in the editor.
    // This ensures the diff is always against what the user actually sees,
    // regardless of which version they selected from a draft card.
    let originalText: string
    if (isPlatformOptimized && activePlatformKey && activePlatformKey in platformTexts) {
      originalText = platformTexts[activePlatformKey]
    } else {
      originalText = editContentRef.current
    }


    // Create text diff to show suggestions
    const chunks = createTextDiff(originalText, trimmedText)


    const suggestions: TextSuggestions = {
      original: originalText,
      refined: trimmedText,
      chunks: chunks,
      // Store context for platform optimization - use platform name (lowercase) as the key
      // since platformTexts is keyed by platform name, not account ID
      platformOptimizationContext: isPlatformOptimized && activePlatformKey ? {
        isPlatformOptimized: true,
        activePlatformTab: activePlatformKey
      } : undefined
    }

    // Update text suggestions to show the diff with modify suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.set(postId, suggestions)
      return newMap
    })


    // DO NOT update editContent, onDraftUpdate, or save to database here
    // This function ONLY creates the diff view for the user to review
    // The user must explicitly click "Apply All Changes" to update the content
    // This prevents AI suggestions from being auto-saved to localStorage before user approval

  }, [displayPost, draftPost, isPlatformOptimized, activePlatformTab, platformTexts, socialAccounts])

  // Handle direct text apply from agent chat (no diff, sets content immediately)
  const handleDirectTextApply = React.useCallback((text: string, platforms?: string[]) => {
    const trimmedText = text.trim()

    // Determine if we're in a platform-specific tab
    const activePlatformKey = activeTab !== 'base' ? activeTab : null

    if (isPlatformOptimized && activePlatformKey && onPlatformTextsChange) {
      // Update only the active platform's text — the editor reads from platformTexts[activeTab]
      onPlatformTextsChange({
        ...platformTexts,
        [activePlatformKey]: trimmedText,
      })
    } else {
      // Base tab: update editContent (what the editor displays) and persist to draft
      setEditContent(trimmedText)
      // Immediately update ref so subsequent refinements use the correct base text
      editContentRef.current = trimmedText
      if (onDraftUpdate && draftPost) {
        onDraftUpdate({
          ...draftPost,
          content: {
            ...draftPost.content,
            text: trimmedText,
          },
        })
      }
    }

    // Apply platforms from the draft if provided
    if (platforms && platforms.length > 0) {
      // Map platform names to account IDs
      const accountIds: string[] = []
      const seen = new Set<string>()
      for (const platformOrId of platforms) {
        // Check if it's already an account ID
        const byId = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive)
        if (byId) {
          if (!seen.has(byId.id)) {
            accountIds.push(byId.id)
            seen.add(byId.id)
          }
        } else {
          // It's a platform name — find matching active accounts
          const matches = socialAccounts.filter(acc => acc.platform === platformOrId && acc.isActive)
          for (const acc of matches) {
            if (!seen.has(acc.id)) {
              accountIds.push(acc.id)
              seen.add(acc.id)
            }
          }
        }
      }
      if (accountIds.length > 0) {
        setEditPlatforms(accountIds)
      }
    }
  }, [draftPost, onDraftUpdate, activeTab, isPlatformOptimized, onPlatformTextsChange, platformTexts, socialAccounts, setEditPlatforms])

  // Handle chunk discard
  const handleDiscardChunk = React.useCallback(async (postId: string, chunkId: string) => {
    const suggestions = textSuggestionsRef.current.get(postId) || textSuggestions.get(postId)
    if (!suggestions) return

    // Get platform context - prefer from suggestion, but fall back to current state
    const platformContext = suggestions.platformOptimizationContext
    // Get current active platform key for fallback - try activePlatformTab first, then first selected platform
    let currentPlatformKey: string | undefined
    if (activePlatformTab) {
      const activeAccount = socialAccounts.find(acc => acc.id === activePlatformTab)
      currentPlatformKey = activeAccount?.platform.toLowerCase()
    }
    // Fallback to first selected platform if no active tab
    if (!currentPlatformKey && editPlatforms.length > 0) {
      const firstPlatformAccount = socialAccounts.find(acc => acc.id === editPlatforms[0])
      currentPlatformKey = firstPlatformAccount?.platform.toLowerCase()
    }

    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      const current = prev.get(postId)
      if (!current) return newMap

      const chunkIndex = current.chunks.findIndex(c => c.id === chunkId)
      if (chunkIndex === -1) return newMap

      const targetChunk = current.chunks[chunkIndex]
      let updatedChunks: typeof current.chunks

      // Handle discarding a removed chunk (undo the deletion, restore the text)
      if (targetChunk.type === 'removed') {
        // Convert the removed chunk to unchanged (restore the original text)
        updatedChunks = current.chunks.map(c => {
          if (c.id === chunkId) {
            return { ...c, type: 'unchanged' as const, accepted: undefined }
          }
          return { ...c }
        })
      }
      // When discarding an added chunk:
      // 1. Remove the added chunk completely (green highlight disappears)
      // 2. Convert the immediately preceding removed chunk to unchanged (red strikethrough becomes normal text, no highlight)
      //    This restores the original text that was proposed for removal
      else if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
        // Convert the preceding removed chunk to unchanged and remove the added chunk
        updatedChunks = current.chunks
          .map((c, idx) => {
            if (idx === chunkIndex - 1) {
              return {
                ...c,
                type: 'unchanged' as const,
                accepted: undefined
              }
            }
            if (c.id === chunkId) {
              return null // Mark for removal
            }
            return { ...c }
          })
          .filter((c): c is NonNullable<typeof c> => c !== null)
      } else {
        // No preceding removed chunk, just remove the added chunk
        updatedChunks = current.chunks
          .filter(c => c.id !== chunkId)
          .map(c => ({ ...c }))
      }

      // Consolidate adjacent unchanged chunks
      updatedChunks = consolidateChunks(updatedChunks)

      // Check if all changes are now accepted (no more pending added or removed chunks)
      const allAccepted = !updatedChunks.some(c =>
        (c.type === 'added' && c.accepted !== true) || c.type === 'removed'
      )


      // Rebuild editable text
      const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)

      // Update suggestions with platformOptimizationContext preserved
      const updatedSuggestions: TextSuggestions = {
        original: current.original,
        refined: current.refined,
        chunks: updatedChunks,
        platformKey: current.platformKey,
        platformOptimizationContext: current.platformOptimizationContext
      }
      newMap.set(postId, updatedSuggestions)

      // Update editContent for display
      setEditContent(rebuiltEditableText)

      // Determine the platform key to use - prefer from suggestion, fall back to current state
      const platformKeyToUpdate = platformContext?.activePlatformTab || currentPlatformKey
      const shouldUpdatePlatformTexts = (platformContext?.isPlatformOptimized || isPlatformOptimized) && platformKeyToUpdate && onPlatformTextsChange

      // Handle platform-optimized suggestions
      if (shouldUpdatePlatformTexts) {
        // Update the platform-specific text instead of base content
        const updatedPlatformTexts = {
          ...platformTexts,
          [platformKeyToUpdate]: rebuiltEditableText.trim()
        }
        onPlatformTextsChange(updatedPlatformTexts)

        // If all accepted, clear suggestions immediately
        if (allAccepted) {
          newMap.delete(postId)
        }
      } else if (mode === 'compose' && onDraftUpdate && draftPost) {
        // Update draft with current text (base content, not platform-optimized)
        onDraftUpdate({
          content: { ...draftPost.content, text: rebuiltEditableText.trim() }
        }).catch((error) => {
          console.error('Error updating draft:', error)
          toast.error('Failed to save changes')
        })

        // If all accepted, clear suggestions immediately
        if (allAccepted) {
          newMap.delete(postId)
        }
      } else if (mode === 'review' && allAccepted) {
        // In review mode, save to post when all chunks processed
        // Clear suggestions immediately
        newMap.delete(postId)

        const mediaUrls = editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || [])

        // Use IIFE to handle async token retrieval
        ;(async () => {
          try {
            const { getAuth } = await import('firebase/auth')
            const auth = getAuth()
            const updateToken = await auth.currentUser?.getIdToken()
            await fetch('/api/posts/update', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${updateToken}`,
              },
              body: JSON.stringify({
                postId,
                content: {
                  text: rebuiltEditableText.trim(),
                  mediaUrls: mediaUrls
                },
                textSuggestions: null,
                userId: user?.uid
              })
            })
            await refreshPosts()
          } catch (error) {
            console.error('Error updating post:', error)
            toast.error('Failed to save changes')
          }
        })()
      }

      return newMap
    })
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, onPlatformTextsChange, platformTexts, isPlatformOptimized, activePlatformTab, socialAccounts, editPlatforms])

  // Handle chunk acceptance
  const handleAcceptChunk = React.useCallback(async (postId: string, chunkId: string) => {
    const suggestions = textSuggestionsRef.current.get(postId) || textSuggestions.get(postId)
    if (!suggestions) return

    // Get platform context - prefer from suggestion, but fall back to current state
    const platformContext = suggestions.platformOptimizationContext
    // Get current active platform key for fallback - try activePlatformTab first, then first selected platform
    let currentPlatformKey: string | undefined
    if (activePlatformTab) {
      const activeAccount = socialAccounts.find(acc => acc.id === activePlatformTab)
      currentPlatformKey = activeAccount?.platform.toLowerCase()
    }
    // Fallback to first selected platform if no active tab
    if (!currentPlatformKey && editPlatforms.length > 0) {
      const firstPlatformAccount = socialAccounts.find(acc => acc.id === editPlatforms[0])
      currentPlatformKey = firstPlatformAccount?.platform.toLowerCase()
    }

    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      const current = prev.get(postId)
      if (!current) return prev

      const chunkIndex = current.chunks.findIndex(c => c.id === chunkId)
      if (chunkIndex === -1) return prev

      const targetChunk = current.chunks[chunkIndex]
      let updatedChunks: typeof current.chunks

      // Handle accepting a removed chunk (pure deletion like hashtag removal)
      if (targetChunk.type === 'removed') {
        // Remove the chunk entirely - the text is deleted
        updatedChunks = current.chunks.filter(c => c.id !== chunkId)
      }
      // When accepting an added chunk:
      // 1. Remove the immediately preceding removed chunk if it exists
      // 2. Convert the added chunk to unchanged
      else if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
        updatedChunks = current.chunks
          .map((c, idx) => {
            if (idx === chunkIndex - 1) {
              return null // Mark for removal
            }
            if (c.id === chunkId) {
              return { ...c, type: 'unchanged' as const, accepted: undefined }
            }
            return { ...c }
          })
          .filter((c): c is NonNullable<typeof c> => c !== null)
      } else {
        updatedChunks = current.chunks.map(c => {
          if (c.id === chunkId) {
            return { ...c, type: 'unchanged' as const, accepted: undefined }
          }
          return { ...c }
        })
      }

      // Consolidate adjacent unchanged chunks
      updatedChunks = consolidateChunks(updatedChunks)

      // Check if all changes are now accepted (no pending added or removed chunks)
      const allAccepted = !updatedChunks.some(c =>
        (c.type === 'added' && c.accepted !== true) || c.type === 'removed'
      )


      // Rebuild editable text
      const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)

      // Update suggestions with platformOptimizationContext preserved
      const updatedSuggestions: TextSuggestions = {
        original: current.original,
        refined: current.refined,
        chunks: updatedChunks,
        platformKey: current.platformKey,
        platformOptimizationContext: current.platformOptimizationContext
      }
      newMap.set(postId, updatedSuggestions)

      // Update editContent for display
      setEditContent(rebuiltEditableText)

      // If all accepted, update draft/platform texts and clear suggestions immediately
      if (allAccepted) {
        // Clear suggestions from the map immediately
        newMap.delete(postId)

        // Determine the platform key to use - prefer from suggestion, fall back to current state
        const platformKeyToUpdate = platformContext?.activePlatformTab || currentPlatformKey
        const shouldUpdatePlatformTexts = (platformContext?.isPlatformOptimized || isPlatformOptimized) && platformKeyToUpdate && onPlatformTextsChange

        // Handle platform-optimized suggestions
        if (shouldUpdatePlatformTexts) {
          // Update the platform-specific text instead of base content
          const updatedPlatformTexts = {
            ...platformTexts,
            [platformKeyToUpdate]: rebuiltEditableText.trim()
          }
          onPlatformTextsChange(updatedPlatformTexts)
        } else if (mode === 'compose' && onDraftUpdate && draftPost) {
          // Update draft with final text (base content, not platform-optimized)
          onDraftUpdate({
            content: { ...draftPost.content, text: rebuiltEditableText.trim() }
          }).catch((error) => {
            console.error('Error updating draft:', error)
            toast.error('Failed to save changes')
          })
        }
      }

      return newMap
    })
  }, [textSuggestions, mode, draftPost, onDraftUpdate, onPlatformTextsChange, platformTexts, isPlatformOptimized, activePlatformTab, socialAccounts, editPlatforms])

  // Handle date/time update
  const handleDateTimeUpdate = async (postId: string, date: string, time: string) => {
    if (!user?.uid || !post) return

    const [hours, minutes] = time.split(':')
    const scheduledFor = new Date(date)
    scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)

    try {
      const { getAuth } = await import('firebase/auth')
      const auth = getAuth()
      const updateToken = await auth.currentUser?.getIdToken()
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${updateToken}`,
        },
        body: JSON.stringify({
          postId,
          scheduledFor: scheduledFor.toISOString(),
          userId: user.uid,
        }),
      })

      if (response.ok) {
        await refreshPosts()
        if (mode !== 'review') {
          toast.success(tToasts('scheduleUpdated'))
        }
      } else {
        toast.error('Failed to update schedule')
      }
    } catch (error) {
      console.error('Error updating schedule:', error)
      toast.error('Failed to update schedule')
    }
  }

  // In compose mode, use keptMediaUrls or draftPost media, otherwise use post media
  const currentMediaUrls = React.useMemo(() => {
    const baseUrls = mode === 'compose' 
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))
    
    // Filter out blob URLs - all media should be Firebase URLs
    return baseUrls.filter(url => 
      !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
    )
  }, [mode, keptMediaUrls, draftPost?.content?.mediaUrls, editingPost?.id, displayPost?.id, displayPost?.content?.mediaUrls])

  // Track previous media state to detect removals (using currentMediaUrls for accurate tracking)
  const prevMediaRef = React.useRef<{ urls: string[] }>({ urls: [] })

  // Effect to remove incompatible platforms when media is detached
  // DISABLED: This was causing false positives when media detection failed temporarily
  // Backend validation handles media requirements properly before creating posts
  // React.useEffect(() => {
  //   if (mode !== 'compose' || editPlatforms.length === 0) return

  //   // Use currentMediaUrls (source of truth) instead of keptMediaUrls
  //   const currentUrls = currentMediaUrls.length
  //   const prevUrls = prevMediaRef.current.urls.length

  //   // Only check when media count decreases (media was removed)
  //   const mediaDecreased = currentUrls < prevUrls

  //   // Update ref for next comparison (use currentMediaUrls)
  //   prevMediaRef.current = { urls: [...currentMediaUrls] }

  //   // Skip validation on initial load when media is being added (not removed)
  //   // This prevents false removals when component first mounts with media
  //   if (prevUrls === 0 && currentUrls > 0) {
  //     return
  //   }

  //   // Only validate and remove platforms when media was actually removed
  //   // Skip if media count hasn't changed or increased
  //   if (!mediaDecreased) {
  //     // Media count stayed the same or increased - no need to remove platforms
  //     return
  //   }

  //   // Media was removed - validate platforms that require media
  //   // Check each selected platform to see if it's still valid
  //   const incompatiblePlatforms: Array<{ id: string; platform: string; reason: string }> = []

  //   editPlatforms.forEach(platformOrId => {
  //     const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
  //     if (!account) return

  //     // Use currentMediaUrls for validation - this includes all media (keptMediaUrls + draftPost media)
  //     const validation = canSelectPlatform(account.platform, currentMediaUrls, [])
  //     if (!validation.canSelect) {
  //       incompatiblePlatforms.push({
  //         id: account.id,
  //         platform: account.platform,
  //         reason: validation.reason || `${account.platform} requires media`
  //       })
  //     }
  //   })

  //   // Remove incompatible platforms (only if media was removed)
  //   if (incompatiblePlatforms.length > 0 && mediaDecreased) {
  //     const removedIds = incompatiblePlatforms.map(p => p.id)
  //     setEditPlatforms(prev => prev.filter(p => !removedIds.includes(p)))

  //     // Show toast notifications for each removed platform
  //     incompatiblePlatforms.forEach(({ platform, reason }) => {
  //       const account = socialAccounts.find(acc => acc.platform === platform)
  //       const displayName = account?.accountName || platform
  //       toast.error(`${displayName} was removed: ${reason}`)
  //     })
  //   }
  // }, [currentMediaUrls, editPlatforms, socialAccounts, canSelectPlatform, mode, hasImageMedia, hasVideoMedia])

  // Keep the ref updated for potential future use, but don't run validation
  React.useEffect(() => {
    prevMediaRef.current = { urls: [...currentMediaUrls] }
  }, [currentMediaUrls])

  // If no post in review mode, show empty state
  // In compose mode, we always show the canvas even if draftPost is empty
  if (!displayPost && mode === 'review') {
    return (
      <div className="flex items-center justify-center h-full text-gray-500 dark:text-muted-foreground">
        <div className="text-center">
          <FileText className="h-12 w-12 mx-auto mb-4 text-gray-400 dark:text-muted-foreground" />
          <p className="text-sm">No post selected</p>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex items-stretch h-full overflow-hidden min-w-0 transition-[margin] duration-200 ${composeSidebarCollapsed ? 'mr-6' : 'mr-[calc(448px+1.5rem)]'}`}>
      {/* Left Column: Post Card */}
      <div className={`flex-1 min-w-0 flex flex-col overflow-y-auto ${
        composeSidebarCollapsed && leftSidebarCollapsed ? 'mx-auto' : ''
      } ${
        isSidebarCollapsed
          ? 'max-w-5xl xl:max-w-6xl 2xl:max-w-7xl'
          : 'max-w-4xl xl:max-w-5xl 2xl:max-w-6xl'
      }`}>
        <div className="flex flex-col px-0 gap-4 min-w-0">
          {/* Compose Header */}
          {mode === 'compose' && (
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Compose</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setMediaSelectionDialogOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-gray-200 dark:border-[#222222] text-gray-600 dark:text-[#777777] hover:text-gray-900 dark:hover:text-white text-xs font-medium transition-colors"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Add media
                </button>
                {onSaveDraft && (
                  <button
                    onClick={onSaveDraft}
                    disabled={isSavingDraft}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-gray-200 dark:border-[#222222] text-gray-600 dark:text-[#777777] hover:text-gray-900 dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-50"
                  >
                    Save draft
                  </button>
                )}
                {onPostNow && (
                  <button
                    onClick={onPostNow}
                    disabled={isPosting}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-palette-orange text-[#0A0A0A] text-xs font-semibold hover:bg-palette-orange/90 transition-colors disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Publish
                  </button>
                )}
              </div>
            </div>
          )}

          <Card className="bg-white dark:bg-[#141414] !border !border-gray-200 dark:!border-[#222222] shadow-none rounded-xl overflow-hidden">
            <CardContent className="p-0 flex flex-col min-w-0">
              <div className="flex flex-col min-w-0">
                {/* Scheduled post banner */}
                {forceReadOnly && onUnschedule && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200/60 dark:border-amber-800/40">
                    <div className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
                      <Clock className="h-4 w-4 flex-shrink-0" />
                      <span>{tMedia('scheduledReadOnly')}</span>
                    </div>
                    <button
                      onClick={onUnschedule}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600 text-white hover:bg-amber-700 transition-colors flex-shrink-0"
                    >
                      <Pencil className="h-3 w-3" />
                      {tMedia('unscheduleToEdit')}
                    </button>
                  </div>
                )}
                {/* Post Content */}
              {(() => {
                const postId = post?.id || draftPost?.id || 'draft-preview'
                const isGenerating = isGeneratingAI.get(postId) || false
                const refinementMode = refinementModes.get(postId) || 'text'
                const isRefiningText = isGenerating && refinementMode === 'text'
                const isRefiningImage = isGenerating && refinementMode === 'image'
                const suggestions = textSuggestions.get(postId)
                const hasPending = hasPendingChanges(suggestions)


                const hasAnySuggestions = suggestions && suggestions.chunks && suggestions.chunks.length > 0
                // Check for pending changes - either added chunks that aren't accepted OR removed chunks that aren't accepted
                // This handles both additions AND removals (like removing hashtags)
                const hasPendingChanges_local = hasAnySuggestions && suggestions?.chunks?.some(c =>
                  (c.type === 'added' && c.accepted !== true) ||
                  (c.type === 'removed' && c.accepted !== true)
                ) || false

                // Show suggestions if available AND there are pending changes (in same location as editor)
                // Once all suggestions are resolved, automatically switch back to editable editor
                if (hasAnySuggestions && hasPendingChanges_local) {
                  return (
                    <div className="flex flex-col">
                      <PostContentEditor
                        content={editContent}
                        isReadOnly={true}
                        onChange={() => {}}
                        // Platform optimization - maintain tabs and validation
                        platformTexts={platformTexts}
                        onPlatformTextsChange={onPlatformTextsChange}
                        activeTab={activeTab}
                        onActiveTabChange={onActiveTabChange}
                        onAddPlatformTab={undefined}
                        onRemovePlatformTab={undefined}
                        selectedPlatforms={editPlatforms}
                        socialAccounts={socialAccounts}
                        // Validation props - keep validation bar visible
                        mediaUrls={currentMediaUrls}
                        onValidationChange={handleValidationChange}
                        onPlatformValidationsChange={setPlatformValidations}
                        reelsPlatforms={reelsPlatforms}
                        isPlatformOptimized={isPlatformOptimized}
                        optimizedPlatformTexts={platformTexts}
                        // Replace textarea with TextSuggestionsView
                        contentOverride={
                          <TextSuggestionsView
                            suggestions={suggestions}
                            onAcceptChunk={(chunkId) => handleAcceptChunk(postId, chunkId)}
                            onDiscardChunk={(chunkId) => handleDiscardChunk(postId, chunkId)}
                            hasPendingChanges={hasPending}
                            isReadOnly={isReadOnly}
                          />
                        }
                        hideActionsBar
                        pinterestBoardIds={pinterestBoardIds}
                        topicTitle={editingPost?.topicTitle}
                      />
                    </div>
                  )
                }

                // Show editor (editable) when no pending suggestions
                return (
                  <div
                    className="flex flex-col"
                    data-tour="compose-editor"
                  >
                      <PostContentEditor
                    content={editContent}
                    isReadOnly={isReadOnly}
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
                        
                        // All media should be Firebase URLs (uploaded immediately when selected)
                        const mediaUrlsToSave = keptMediaUrls.filter(url => 
                          !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
                        )
                        
                        onDraftUpdate({ 
                          content: { ...draftPost.content, text: newValue, mediaUrls: mediaUrlsToSave },
                          platformTexts: platformTexts
                        })
                      }
                    }}
                    maxLength={3000}
                    placeholder="Post content..."
                    // Show loading overlay when refining text (NOT when refining images)
                    isGenerating={(isRefiningText && !isRefiningImage) || isGeneratingFromTopic}
                    generatingText={isGeneratingFromTopic ? generatingFromTopicText : undefined}
                    refinementMode={refinementMode}
                    // Draft actions - only show in compose mode
                    onSaveDraft={mode === 'compose' ? onSaveDraft : undefined}
                    isSavingDraft={mode === 'compose' ? isSavingDraft : false}
                    // Platform optimization - show in compose and review modes
                    platformTexts={platformTexts}
                    onPlatformTextsChange={onPlatformTextsChange}
                    activeTab={activeTab}
                    onActiveTabChange={onActiveTabChange}
                    onAddPlatformTab={isReadOnly ? undefined : onAddPlatformTab}
                    onRemovePlatformTab={isReadOnly ? undefined : onRemovePlatformTab}
                    selectedPlatforms={editPlatforms}
                    socialAccounts={socialAccounts}
                    isOptimizingPlatforms={isOptimizingPlatforms}
                    // Validation props
                    mediaUrls={currentMediaUrls}
                    onValidationChange={handleValidationChange}
                    onPlatformValidationsChange={setPlatformValidations}
                    reelsPlatforms={reelsPlatforms}
                    isPlatformOptimized={isPlatformOptimized}
                    optimizedPlatformTexts={platformTexts}
                    pinterestBoardIds={pinterestBoardIds}
                    topicTitle={editingPost?.topicTitle}
                  />
                  </div>
                )
              })()}

              {/* Media Carousel - Always show in compose and review modes */}
              {(() => {
                const postId = post?.id || draftPost?.id || 'draft-preview'
                // Default to 'text' mode if not set (enables drag and drop by default)
                const currentRefinementMode = refinementModes.get(postId) || 'text'
                const isImageRefinementMode = currentRefinementMode === 'image'
                const selectedImageUrl = selectedImageForRefinement.get(postId)?.original
                
                // Check if an image is currently being generated (either refining existing or generating new)
                const isGeneratingImage = isGeneratingAI.get(postId) || false
                const isRefiningImage = isGeneratingImage && isImageRefinementMode && !!selectedImageUrl
                const isGeneratingNewImage = isGeneratingImage && isImageRefinementMode && !selectedImageUrl
                
                return (
                  <div className="flex-shrink-0 min-w-0 overflow-hidden border-t border-gray-200 dark:border-[#222222]" data-tour="compose-media">
                  <div>
                    
                    <MediaCarousel
                    mediaUrls={keptMediaUrls}
                    newMediaFiles={[]}
                    isReadOnly={isReadOnly}
                    onMediaUrlsChange={(urls) => {
                      setKeptMediaUrls(urls)
                      if (mode === 'compose' && onDraftUpdate && draftPost) {
                        onDraftUpdate({
                          content: { ...draftPost.content, mediaUrls: urls }
                        })
                      }
                    }}
                    onNewMediaFilesChange={() => {}}
                    onPasteFiles={async (pastedFiles) => {
                      if (!user?.uid || !workspaceId || pastedFiles.length === 0) return
                      try {
                        toast.info(`Uploading ${pastedFiles.length} pasted image(s)...`)
                        const { getAuth: getAuthForUpload } = await import('firebase/auth')
                        const authForUpload = getAuthForUpload()
                        const uploadToken = await authForUpload.currentUser?.getIdToken()
                        const uploadPromises = pastedFiles.map(async (mediaFile) => {
                          const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
                          await fetch(`/api/workspace/${workspaceId}/media`, {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              'Authorization': `Bearer ${uploadToken}`,
                            },
                            body: JSON.stringify({
                              url: firebaseUrl,
                              name: mediaFile.file.name,
                              type: 'image',
                              size: mediaFile.file.size,
                              userId: user.uid,
                              tags: ['compose'],
                            })
                          })
                          URL.revokeObjectURL(mediaFile.preview)
                          return firebaseUrl
                        })
                        const uploadedUrls = await Promise.all(uploadPromises)
                        setKeptMediaUrls(prev => {
                          const updated = [...prev, ...uploadedUrls]
                          if (mode === 'compose' && onDraftUpdate && draftPost) {
                            onDraftUpdate({ content: { ...draftPost.content, mediaUrls: updated } })
                          }
                          return updated
                        })
                        toast.success(`Uploaded ${uploadedUrls.length} pasted image(s)`)
                      } catch (error) {
                        console.error('Error uploading pasted images:', error)
                        toast.error(tToasts('failedUploadMedia'))
                      }
                    }}
                    onMediaClick={(urls, index) => {
                      setSelectedMediaUrls(urls)
                      setSelectedMediaIndex(index)
                      setMediaPreviewOpen(true)
                    }}
                    onAddMedia={() => setMediaSelectionDialogOpen(true)}
                    isEditing={true}
                    alwaysShow={true}
                    // Media is always draggable regardless of refinement mode
                    // In image refinement mode, images can also be selected for reference
                    isImageRefinementMode={isImageRefinementMode}
                    selectedImageForRefinement={selectedImageUrl}
                    onSelectImageForRefinement={(imageUrl) => {
                      const newSelection = new Map(selectedImageForRefinement)
                      const existing = selectedImageForRefinement.get(postId)
                      // Toggle selection: if clicking the same image that's already selected, deselect it
                      if (existing?.original === imageUrl) {
                        newSelection.delete(postId)
                      } else {
                        newSelection.set(postId, { original: imageUrl, refined: existing?.refined })
                      }
                      setSelectedImageForRefinement(newSelection)
                    }}
                    onDeselectImageForRefinement={() => {
                      const newSelection = new Map(selectedImageForRefinement)
                      newSelection.delete(postId)
                      setSelectedImageForRefinement(newSelection)
                    }}
                    isGeneratingImage={isRefiningImage || isGeneratingNewImage}
                    isGeneratingNewImage={isGeneratingNewImage}
                  />
                  </div>
                  </div>
                )
              })()}

              {/* Validation Bar - Bottom of card */}
              {editPlatforms.length > 0 && (
                <ValidationBar
                  content={editContent}
                  mediaUrls={currentMediaUrls}
                  selectedPlatforms={editPlatforms}
                  socialAccounts={socialAccounts}
                  platformTexts={platformTexts}
                  onValidationChange={handleValidationChange}
                  onPlatformValidationsChange={setPlatformValidations}
                  reelsPlatforms={reelsPlatforms}
                  isPlatformOptimized={isPlatformOptimized}
                  optimizedPlatformTexts={platformTexts}
                  pinterestBoardIds={pinterestBoardIds}
                />
              )}
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      {/* Right Sidebar: Preview and Schedule */}
      {displayPost && (
        <ComposeSidebar
          collapsed={composeSidebarCollapsed}
          onToggleCollapse={() => setComposeSidebarCollapsed(prev => !prev)}
          chatResetKey={chatResetKey}
          mode={mode}
          displayPost={displayPost}
          draftPost={draftPost || null}
          editContent={editContent}
          currentMediaUrls={currentMediaUrls}
          editPlatforms={editPlatforms}
          socialAccounts={socialAccounts}
          selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || '')}
          previewTheme={previewTheme}
          onPreviewThemeChange={setPreviewTheme}
          textSuggestions={textSuggestions}
          composeMode={composeMode}
          onComposeModeChange={onComposeModeChange}
          publishMode={publishMode}
          scheduledDate={scheduledDate}
          scheduledTime={scheduledTime}
          editDate={editDate}
          editTime={editTime}
          isSavingDraft={isSavingDraft}
          isPosting={isPosting}
          onSaveDraft={onSaveDraft}
          onPostNow={onPostNow}
          onSchedule={onSchedule}
          onPublishModeChange={onPublishModeChange}
          onScheduledDateChange={onScheduledDateChange}
          onScheduledTimeChange={onScheduledTimeChange}
          onEditDateChange={setEditDate}
          onEditTimeChange={setEditTime}
          onDateTimeUpdate={(date, time) => {
            if (post) {
              handleDateTimeUpdate(post.id, date, time)
            }
          }}
          post={post}
          onDateTimeUpdateForPost={handleDateTimeUpdate}
          workspaceId={workspaceId}
          onAcceptAISuggestion={handleAcceptAISuggestion}
          onDirectTextApply={handleDirectTextApply}
          onMediaUpdate={handleMediaUpdate}
          onAcceptAllSuggestions={(postId) => handleAcceptAll(postId)}
          onDiscardAllSuggestions={(postId) => handleDiscardAll(postId)}
          isPlatformOptimized={isPlatformOptimized}
          optimizedPlatformTexts={platformTexts}
          activePlatformTab={activePlatformTab}
          validationErrors={aiChatValidationContext.errors}
          platformCharacterLimit={aiChatValidationContext.characterLimit}
          pinterestBoardIds={pinterestBoardIds}
          onPinterestBoardChange={onPinterestBoardChange}
          pinterestPinTitles={pinterestPinTitles}
          onPinterestPinTitleChange={onPinterestPinTitleChange}
          tiktokConfigs={tiktokConfigs}
          onTiktokConfigChange={onTiktokConfigChange}
          instagramReelConfigs={instagramReelConfigs}
          onInstagramReelConfigChange={onInstagramReelConfigChange}
          instagramFacebookPostConfigs={instagramFacebookPostConfigs}
          onInstagramFacebookPostConfigChange={onInstagramFacebookPostConfigChange}
          youtubeConfigs={youtubeConfigs}
          onYoutubeConfigChange={onYoutubeConfigChange}
          xCommunityConfigs={xCommunityConfigs}
          onXCommunityConfigChange={onXCommunityConfigChange}
          onReelsPlatformsChange={handleReelsPlatformsChange}
          isReadOnly={isReadOnly}
          onPlatformSelect={(platformId) => {
            const postId = displayPost?.id || draftPost?.id || 'draft-preview'
            setSelectedPlatformForView(prev => {
              // Return same reference if already set to same value
              if (prev.get(postId) === platformId) {
                return prev
              }
              const newMap = new Map(prev)
              newMap.set(postId, platformId)
              return newMap
            })
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              // This allows the selection to persist
            }
          }}
          onPlatformRemove={(platformOrId) => {
            // Use functional update to handle batched removals correctly
            // (when switching sections, multiple removes are called in a loop)
            setEditPlatforms(prev => {
              const updated = prev.filter(p => p !== platformOrId)

              // Side effects for compose mode
              if (mode === 'compose' && onDraftUpdate && draftPost) {
                onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
              }

              return updated
            })

            // Get the platform key for the removed account
            const removedAccount = socialAccounts.find(acc => acc.id === platformOrId)
            const removedPlatformKey = removedAccount?.platform.toLowerCase()

            // Check if there are still other accounts of the same platform in the remaining selection
            const hasOtherAccountsOfSamePlatform = editPlatforms.filter(id => id !== platformOrId).some(accountId => {
              const account = socialAccounts.find(acc => acc.id === accountId)
              return account?.platform.toLowerCase() === removedPlatformKey
            })

            // Only remove the platform tab if NO other accounts of that platform remain
            if (removedPlatformKey && platformTexts[removedPlatformKey] && onPlatformTextsChange && !hasOtherAccountsOfSamePlatform) {
              // eslint-disable-next-line @typescript-eslint/no-unused-vars
              const { [removedPlatformKey]: _removed, ...restTexts } = platformTexts
              onPlatformTextsChange(restTexts)

              // If the removed platform was the active tab, switch to base
              if (activeTab === removedPlatformKey && onActiveTabChange) {
                onActiveTabChange('base')
              }
            }
          }}
          onPlatformAdd={(platformId) => {
            // Use functional update to handle batched operations correctly
            // (this is called right after batched removals when switching sections)
            setEditPlatforms(prev => {
              const updated = [...prev, platformId]

              // Side effects for compose mode
              if (mode === 'compose' && onDraftUpdate && draftPost) {
                onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
              }

              return updated
            })

            // If the added platform already has an optimized text, switch to that tab
            const account = socialAccounts.find(acc => acc.id === platformId)
            if (account) {
              const addedPlatformKey = account.platform.toLowerCase()
              const hasExistingOptimizedText = addedPlatformKey in platformTexts && platformTexts[addedPlatformKey]
              if (hasExistingOptimizedText && onActiveTabChange) {
                onActiveTabChange(addedPlatformKey)
              }
            }
          }}
          showAvailablePlatforms={showAvailablePlatforms}
          onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
          canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, [])}
          hasPlatformTexts={!!(displayPost?.platformTexts && Object.keys(displayPost.platformTexts).length > 0)}
          platformTexts={displayPost?.platformTexts}
          isContentValid={mode === 'compose' ? isContentValid : true}
          platformValidations={platformValidations}
          reviewDecision={reviewDecision}
          onApprove={onApprove}
          onMarkAsDraft={onMarkAsDraft}
          onDiscard={onDiscard}
          onClearDecision={onClearDecision}
          allChunksResolved={(() => {
            const postId = displayPost?.id || draftPost?.id || 'draft-preview'
            const s = textSuggestions.get(postId)
            if (!s || !s.chunks || s.chunks.length === 0) return false
            return !s.chunks.some(c =>
              (c.type === 'added' && c.accepted !== true) ||
              (c.type === 'removed' && c.accepted !== true)
            )
          })()}
        />
      )}

      {/* Media Selection Dialog */}
      <MediaSelectionDialog
        open={mediaSelectionDialogOpen}
        onOpenChange={setMediaSelectionDialogOpen}
        onSelectMedia={async (newFiles) => {
          const firebaseUrlsToAdd: string[] = []
          const blobFilesToUpload: MediaFile[] = []
          
          // Separate workspace media (already have Firebase URLs) from local uploads (blob URLs)
          newFiles.forEach(file => {
            if (file.firebaseUrl) {
              // Existing workspace media - add Firebase URL to keptMediaUrls
              // Check if URL is already in keptMediaUrls
              const isInKeptUrls = keptMediaUrls.includes(file.firebaseUrl)
              
              if (!isInKeptUrls) {
                firebaseUrlsToAdd.push(file.firebaseUrl)
              }
            } else if (file.preview && file.preview.startsWith('blob:') && file.file) {
              // New file from local computer (blob URL) - upload immediately to Firebase Storage
              blobFilesToUpload.push(file)
            }
          })
          
          // Upload locally uploaded files immediately to Firebase Storage
          // This ensures they behave exactly like workspace media
          if (blobFilesToUpload.length > 0 && user?.uid && workspaceId) {
            try {
              toast.info(`Uploading ${blobFilesToUpload.length} media file(s)...`)

              // Get auth token for media API calls
              const { getAuth: getAuthForUpload } = await import('firebase/auth')
              const authForUpload = getAuthForUpload()
              const uploadToken = await authForUpload.currentUser?.getIdToken()

              const uploadPromises = blobFilesToUpload.map(async (mediaFile) => {
                // Upload to workspace media storage
                const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)

                // Determine file type
                let fileType: 'image' | 'video' | 'pdf' | 'other' = 'other'
                if (mediaFile.file.type.startsWith('image/')) {
                  fileType = 'image'
                } else if (mediaFile.file.type.startsWith('video/')) {
                  fileType = 'video'
                } else if (mediaFile.file.type === 'application/pdf') {
                  fileType = 'pdf'
                }

                // Save metadata to Firestore media collection
                await fetch(`/api/workspace/${workspaceId}/media`, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${uploadToken}`,
                  },
                  body: JSON.stringify({
                    url: firebaseUrl,
                    name: mediaFile.file.name,
                    type: fileType,
                    size: mediaFile.file.size,
                    userId: user.uid,
                    tags: ['compose'] // Tag media from compose page
                  })
                })

                // Revoke blob URL to free memory
                URL.revokeObjectURL(mediaFile.preview)

                return firebaseUrl
              })
              
              const uploadedUrls = await Promise.all(uploadPromises)
              
              // Add uploaded Firebase URLs to keptMediaUrls (same as workspace media)
              firebaseUrlsToAdd.push(...uploadedUrls)
              
              toast.success(`Uploaded ${uploadedUrls.length} media file(s)`)
            } catch (error) {
              console.error('Error uploading media files:', error)
              toast.error(tToasts('failedUploadMedia'))
              // Don't add files if upload failed
              return
            }
          }
          
          // Add Firebase URLs to keptMediaUrls (for drag-and-drop)
          // Now all media (workspace + locally uploaded) are Firebase URLs
          if (firebaseUrlsToAdd.length > 0) {
            setKeptMediaUrls(prev => [...prev, ...firebaseUrlsToAdd])
            
            // Update draft with Firebase URLs
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              const updatedMediaUrls = [...keptMediaUrls, ...firebaseUrlsToAdd].filter(url => 
                !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
              )
              onDraftUpdate({ 
                content: { 
                  ...draftPost.content, 
                  mediaUrls: updatedMediaUrls
                } 
              })
            }
          }
        }}
        workspaceId={workspaceId}
        selectedPlatforms={editPlatforms}
        socialAccounts={socialAccounts}
        existingMediaFiles={[]}
        acceptTypes="image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*"
      />

      {/* Media Preview Dialog - always mounted to preserve loaded image cache */}
      <MediaPreviewDialog
        mediaUrls={selectedMediaUrls}
        initialIndex={selectedMediaIndex}
        open={mediaPreviewOpen}
        onOpenChange={setMediaPreviewOpen}
      />

      {/* Post Details Modal */}
      {selectedPostForPreview && (
        <PostDetailsModal
          post={selectedPostForPreview}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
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
          socialAccounts={socialAccounts}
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

        .media-carousel-scrollbar {
          scrollbar-width: thin;
          scrollbar-color: rgba(156, 163, 175, 0.3) transparent;
        }

        .media-carousel-scrollbar::-webkit-scrollbar {
          height: 6px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-track {
          background: transparent;
          margin: 0 12px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(156, 163, 175, 0.3);
          border-radius: 3px;
        }

        .media-carousel-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(156, 163, 175, 0.5);
        }

        :is(.dark) .media-carousel-scrollbar {
          scrollbar-color: rgba(255, 255, 255, 0.15) transparent;
        }

        :is(.dark) .media-carousel-scrollbar::-webkit-scrollbar-thumb {
          background-color: rgba(255, 255, 255, 0.15);
        }

        :is(.dark) .media-carousel-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: rgba(255, 255, 255, 0.25);
        }
      `}</style>
    </div>
  )
}
