'use client'

import React from 'react'
import { FileText, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { MediaFile } from '@/components/ui/media-upload'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { MediaPreviewDialog } from '@/components/posts/media-preview-dialog'
import { PlatformSelector } from './compose/platform-selector'
import { PostContentEditor } from './compose/post-content-editor'
import { MediaCarousel } from './compose/media-carousel'
import { RefineSection } from './compose/refine-section'
import { ComposeActions } from './compose/compose-actions'
import { MobilePreview } from '@/components/posts/mobile-preview'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { TextSuggestionsView } from './compose/text-suggestions-view'
import { 
  getPlatformSpecs,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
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
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  campaignId: _campaignId,
  campaign,
  reviewPosts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  scheduledPosts: _scheduledPosts,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  campaigns: _campaigns,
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
          campaignId: null,
          platformStatus: {}
        } as ScheduledPost)
      : post
  }, [mode, draftPost, post, workspaceId, user?.uid])
  
  // State management
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(displayPost || null)
  const [editContent, setEditContent] = React.useState(displayPost?.content?.text || '')
  const [editDate, setEditDate] = React.useState(displayPost ? displayPost.scheduledFor.toISOString().split('T')[0] : '')
  const [editTime, setEditTime] = React.useState(displayPost ? `${displayPost.scheduledFor.getHours().toString().padStart(2, '0')}:${displayPost.scheduledFor.getMinutes().toString().padStart(2, '0')}` : '09:00')
  const [previewVisible, setPreviewVisible] = React.useState(true)
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  // Convert platform names to account IDs for editPlatforms
  const initialPlatforms = React.useMemo(() => {
    if (!displayPost?.platforms) return []
    return displayPost.platforms.map(platformName => {
      // Check if it's already an account ID
      const accountById = socialAccounts.find(a => a.id === platformName)
      if (accountById) return accountById.id
      // Otherwise find by platform name
      const accountByPlatform = socialAccounts.find(a => a.platform === platformName)
      return accountByPlatform?.id || platformName
    })
  }, [displayPost?.platforms, socialAccounts])
  const [editPlatforms, setEditPlatforms] = React.useState<string[]>(initialPlatforms)
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>(displayPost?.content?.mediaUrls || [])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  // Refs to access current values in useEffect without causing dependency issues
  const keptMediaUrlsRef = React.useRef(keptMediaUrls)
  const newMediaFilesRef = React.useRef(newMediaFiles)
  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[] | null>(null)
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [refinementModes, setRefinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map())
  const [aiPrompts, setAiPrompts] = React.useState<Map<string, string>>(new Map())
  const [isGeneratingAI, setIsGeneratingAI] = React.useState<Map<string, boolean>>(new Map())
  const [selectedImageForRefinement, setSelectedImageForRefinement] = React.useState<Map<string, { original: string, refined?: string }>>(new Map()) // Post ID -> { original image URL, optional refined image URL }
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, TextSuggestions>>(new Map()) // Post ID -> text suggestions with diff chunks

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
      // Check file.type property first (set when workspace media is selected)
      if (file.type === 'video') return true
      
      // Check file.file.type for local uploads
      if (file.file?.type?.startsWith('video/')) return true
      
      // Check firebaseUrl or preview URL for video detection (workspace media)
      const urlToCheck = file.firebaseUrl || file.preview
      if (urlToCheck && (urlToCheck.startsWith('http') || urlToCheck.startsWith('https'))) {
        const urlWithoutQuery = urlToCheck.split('?')[0]
        const type = detectMediaTypeFromPath(urlWithoutQuery)
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$)/i.test(urlToCheck)
        return type === 'video' || hasVideoExtension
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

  // Update refs when state changes
  React.useEffect(() => {
    keptMediaUrlsRef.current = keptMediaUrls
  }, [keptMediaUrls])
  
  React.useEffect(() => {
    newMediaFilesRef.current = newMediaFiles
  }, [newMediaFiles])

  // Sync media state when draftPost changes in compose mode
  React.useEffect(() => {
    if (mode === 'compose') {
      const draftMediaUrls = draftPost?.content?.mediaUrls || []
      // Separate blob URLs (temporary, stay in newMediaFiles) from Firebase URLs
      const blobUrls = draftMediaUrls.filter(url => url.startsWith('blob:'))
      const firebaseUrls = draftMediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https')))
      
      // Helper to normalize URLs for comparison (remove query params and fragments)
      const normalizeUrl = (url: string) => url.split('?')[0].split('#')[0]
      
      // Get current state values
      const currentNewMediaFiles = newMediaFilesRef.current
      const currentKeptMediaUrls = keptMediaUrlsRef.current
      
      // Build sets of normalized URLs that are in newMediaFiles (check both firebaseUrl and preview)
      const newMediaFirebaseUrls = new Set(
        currentNewMediaFiles
          .map(f => f.firebaseUrl)
          .filter((url): url is string => !!url)
          .map(normalizeUrl)
      )
      const newMediaPreviews = new Set(
        currentNewMediaFiles
          .map(f => f.preview)
          .filter((url): url is string => !!url && (url.startsWith('http') || url.startsWith('https')))
          .map(normalizeUrl)
      )
      
      // Determine which Firebase URLs should be in keptMediaUrls vs newMediaFiles
      // Compute keptMediaUrls first: URLs that are already kept OR new URLs not in newMediaFiles
      const updatedKeptMediaUrls = firebaseUrls.filter(url => {
        const normalizedUrl = normalizeUrl(url)
        // Keep if already in keptMediaUrls (check normalized)
        if (currentKeptMediaUrls.some(kept => normalizeUrl(kept) === normalizedUrl)) return true
        // Exclude if in newMediaFiles (check both firebaseUrl and preview, normalized)
        if (newMediaFirebaseUrls.has(normalizedUrl) || newMediaPreviews.has(normalizedUrl)) return false
        // Otherwise include (new URL not yet categorized)
        return true
      })
      
      // Update keptMediaUrls
      setKeptMediaUrls(updatedKeptMediaUrls)
      
      // Sync newMediaFiles with both blob URLs and Firebase URLs that are newly added workspace media
      setNewMediaFiles(prevFiles => {
        // Normalize URLs for comparison
        const normalizedBlobUrls = new Set(blobUrls.map(normalizeUrl))
        const normalizedFirebaseUrls = new Set(firebaseUrls.map(normalizeUrl))
        const normalizedKeptUrls = new Set(updatedKeptMediaUrls.map(normalizeUrl))
        
        // Keep existing MediaFile objects that match URLs in draft (both blob and Firebase)
        // Also preserve Firebase URLs in newMediaFiles even if they're not in draft (they're workspace media that was just selected)
        const existingFiles = prevFiles.filter(f => {
          const preview = f.preview
          const firebaseUrl = f.firebaseUrl
          
          // Always keep blob URLs
          if (preview && preview.startsWith('blob:')) {
            const normalizedPreview = normalizeUrl(preview)
            if (normalizedBlobUrls.has(normalizedPreview)) {
              return true
            }
          }
          
          // Keep Firebase URLs that match draft URLs
          if (firebaseUrl || (preview && preview.startsWith('http'))) {
            const urlToCheck = firebaseUrl || preview
            if (urlToCheck) {
              const normalized = normalizeUrl(urlToCheck)
              if (normalizedFirebaseUrls.has(normalized)) {
                return true
              }
            }
          }
          
          // Preserve Firebase URLs in newMediaFiles even if not in draft (workspace media that was just selected)
          // This prevents them from being removed when handleDraftUpdate ignores them
          if (firebaseUrl && !preview?.startsWith('blob:')) {
            // This is a Firebase URL from workspace media - keep it
            return true
          }
          
          return false
        })
        
        // Find URLs in draft that don't have corresponding MediaFile objects
        const existingPreviews = new Set(
          existingFiles.map(f => f.preview).filter((url): url is string => !!url).map(normalizeUrl)
        )
        const existingFirebaseUrls = new Set(
          existingFiles.map(f => f.firebaseUrl).filter((url): url is string => !!url).map(normalizeUrl)
        )
        
        const newBlobUrls = blobUrls.filter(url => !existingPreviews.has(normalizeUrl(url)))
        // Use computed keptMediaUrls instead of ref to avoid race conditions
        const newFirebaseUrls = firebaseUrls.filter(url => {
          const normalized = normalizeUrl(url)
          return !existingPreviews.has(normalized) && 
                 !existingFirebaseUrls.has(normalized) && 
                 !normalizedKeptUrls.has(normalized)
        })
        
          // Create placeholder MediaFile objects for new URLs
          const newPlaceholderFiles: MediaFile[] = [
            ...newBlobUrls.map(url => {
              const urlWithoutQuery = url.split('?')[0]
              const detectedType = detectMediaTypeFromPath(urlWithoutQuery)
              let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
              if (detectedType === 'video') {
                mediaType = 'video'
              } else if (detectedType === 'image' || detectedType === 'gif') {
                mediaType = 'image'
              } else if (detectedType === 'document') {
                mediaType = 'pdf'
              }
              return {
                file: new File([], url.split('/').pop() || 'media'),
                preview: url,
                type: mediaType,
                firebaseUrl: undefined
              }
            }),
            ...newFirebaseUrls.map(url => {
              const urlWithoutQuery = url.split('?')[0]
              const detectedType = detectMediaTypeFromPath(urlWithoutQuery)
              let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
              if (detectedType === 'video') {
                mediaType = 'video'
              } else if (detectedType === 'image' || detectedType === 'gif') {
                mediaType = 'image'
              } else if (detectedType === 'document') {
                mediaType = 'pdf'
              }
              return {
                file: new File([], url.split('/').pop() || 'media'),
                preview: url,
                type: mediaType,
                firebaseUrl: url
              }
            })
          ]
          
          // If draft has no media, clean up blob URLs but preserve Firebase URLs from workspace media
          // Firebase URLs in newMediaFiles represent workspace media that was just selected
          // and may not be in draftPost.mediaUrls because handleDraftUpdate ignores them
          if (draftMediaUrls.length === 0) {
            // Clean up blob URLs to prevent memory leaks
            prevFiles.forEach(file => {
              if (file.preview?.startsWith('blob:')) {
                URL.revokeObjectURL(file.preview)
              }
            })
            // Return existingFiles which includes preserved Firebase URLs
            // existingFiles already contains Firebase URLs due to the preservation logic above
            return existingFiles
          }
          
          return [...existingFiles, ...newPlaceholderFiles]
        })
    }
  }, [mode, draftPost?.content?.mediaUrls, draftPost?.id])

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
  }, [displayPost?.id, displayPost, getPostText, socialAccounts, mode])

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
  }, [selectedPlatformForView, displayPost?.id, displayPost?.platformTexts, displayPost, socialAccounts])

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
      // Otherwise, only sync if editContent is empty (to avoid overwriting user input)
      if (isNewDraft || (postText !== editContent && !editContent)) {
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
      // Filter out blob URLs - they should not be saved in drafts, only Firebase URLs
      const draftMediaUrls = (draftPost.content?.mediaUrls || []).filter(url => 
        !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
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
              const newMap = new Map(prev)
              if (!newMap.has(draftPost.id)) {
                newMap.set(draftPost.id, firstAccount)
              }
              return newMap
            })
          }, 0)
        }
      }
    }
  }, [mode, draftPost, draftPostMediaUrls, draftPostPlatforms, draftPost?.platformTexts, editContent, keptMediaUrls, getPostText, socialAccounts])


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
            targetAudience: {},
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
          targetAudience: {},
          contentGuidelines: {}
        }
      }

      const brandName = brandDna?.brandIdentity?.brandName || 'Brand'
      const postText = editContent
      const refinementMode = refinementModes.get(postId) || 'text'
      const hasExistingImages = currentMediaUrls.some(url => {
        const urlLower = url.toLowerCase()
        return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
      })

      // Always treat as refinement - no distinction between create and refine
      // If there's no existing content, use empty string and the prompt as refinement instructions
      const refineText = refinementMode === 'text'
      const refineImage = hasExistingImages && refinementMode === 'image'
      const generateNewImage = !postText.trim() && refinementMode === 'image' // Generate image when in image mode with no content

      let refinedText = postText
      let newMediaFile: MediaFile | undefined

      // Always use refinement API format - pass existingContent (even if empty) and refinementPrompt
      if (refineText) {
        // First, collect Firebase URLs (already uploaded)
        const firebaseUrls = [
          ...keptMediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http://') || url.startsWith('https://'))),
          ...currentMediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http://') || url.startsWith('https://'))),
          ...newMediaFiles
            .map(file => file.firebaseUrl)
            .filter((url): url is string => !!url && (url.startsWith('http://') || url.startsWith('https://')))
        ]
        
        // Upload files that don't have Firebase URLs yet (have blob URLs or File objects)
        const filesToUpload = newMediaFiles.filter(file => !file.firebaseUrl && file.file)
        const uploadedUrls: string[] = []
        
        if (filesToUpload.length > 0 && user?.uid) {
          try {
            toast.info(`Uploading ${filesToUpload.length} media file(s)...`)
            const uploadPromises = filesToUpload.map(file => 
              StorageService.uploadWorkspaceMedia(workspaceId, file.file)
            )
            const urls = await Promise.all(uploadPromises)
            uploadedUrls.push(...urls)
            
            // Update newMediaFiles with Firebase URLs
            const updatedFiles = newMediaFiles.map(file => {
              const uploadIndex = filesToUpload.indexOf(file)
              if (uploadIndex >= 0 && urls[uploadIndex]) {
                return { ...file, firebaseUrl: urls[uploadIndex] }
              }
              return file
            })
            setNewMediaFiles(updatedFiles)
            
            // Also update keptMediaUrls with the new URLs
            const updatedKeptUrls = [...keptMediaUrls, ...urls]
            setKeptMediaUrls(updatedKeptUrls)
            
            toast.success(`Uploaded ${uploadedUrls.length} media file(s)`)
          } catch (error) {
            console.error('Error uploading media files:', error)
            toast.error('Failed to upload media files. Please try again.')
            // Continue without uploaded files
          }
        }
        
        // Combine all Firebase URLs
        const allMediaUrls = [...firebaseUrls, ...uploadedUrls]
        const uniqueMediaUrls = Array.from(new Set(allMediaUrls.filter(Boolean)))
        
        console.log('📎 Collecting media URLs for text refinement/generation:', {
          currentMediaUrls: currentMediaUrls.length,
          currentMediaUrlsFirebase: currentMediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http://') || url.startsWith('https://'))).length,
          keptMediaUrls: keptMediaUrls.length,
          newMediaFiles: newMediaFiles.length,
          newMediaFilesWithFirebaseUrl: newMediaFiles.filter(f => f.firebaseUrl).length,
          filesToUpload: filesToUpload.length,
          uploadedUrls: uploadedUrls.length,
          totalMediaUrls: uniqueMediaUrls.length,
          urls: uniqueMediaUrls,
          hasPrompt: !!prompt,
          existingContentLength: postText.length
        })
        
        // Always pass as refinement - use existingContent (even if empty) and refinementPrompt
        const response = await fetch('/api/posts/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId,
            brandName,
            campaign: {
              name: campaign?.name || 'General Content',
              description: campaign?.description || '',
            },
            existingContent: postText || '', // Always pass, even if empty
            refinementPrompt: prompt || 'Create engaging social media content', // Always pass prompt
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

      // Refine image
      if (refineImage) {
        const imageSelection = selectedImageForRefinement.get(postId)
        const selectedImageUrl = imageSelection?.original || currentMediaUrls.find(url => {
          const urlLower = url.toLowerCase()
          return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
        })

        if (selectedImageUrl) {
          try {
            let existingImageBase64: string | undefined
            let existingImageMimeType = 'image/png'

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
              toast.error(`Failed to process existing image: ${error instanceof Error ? error.message : 'Unknown error'}. Refining without image reference.`)
            }

            const imageResponse = await fetch('/api/posts/generate-image', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspaceId,
                brandName,
                postText: refinedText,
                refinementPrompt: prompt,
                existingImageBase64,
                existingImageMimeType,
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
            console.error('Error refining image:', error)
            toast.error(`Image refinement failed: ${error instanceof Error ? error.message : 'Unknown error'}. ${refineText ? 'Text has been updated.' : ''}`)
          }
        }
      }

      // Always store suggestions - no distinction between create and refine
      if (refineText && refinedText) {
        const originalText = postText || ''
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
          
          await fetch(`/api/workspace/${workspaceId}/media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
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
            setKeptMediaUrls(prev => {
              const selectedIndex = selectedImageUrl ? prev.indexOf(selectedImageUrl) : -1
              if (selectedIndex >= 0) {
                const newUrls = [...prev]
                newUrls.splice(selectedIndex + 1, 0, uploadedUrl)
                return newUrls
              } else {
                return [...prev, uploadedUrl]
              }
            })

            // Update draft if in compose mode
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              const updatedUrls = [...keptMediaUrls]
              const selectedIndex = selectedImageUrl ? updatedUrls.indexOf(selectedImageUrl) : -1
              if (selectedIndex >= 0) {
                updatedUrls.splice(selectedIndex + 1, 0, uploadedUrl)
              } else {
                updatedUrls.push(uploadedUrl)
              }
              await onDraftUpdate({ 
                content: { ...draftPost.content, mediaUrls: updatedUrls }
              })
            }
          } else {
            // Add new image normally (either refined or newly generated)
            setKeptMediaUrls(prev => [uploadedUrl, ...prev])
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              await onDraftUpdate({ 
                content: { ...draftPost.content, mediaUrls: [uploadedUrl, ...keptMediaUrls] }
              })
            }
          }
          
          // Show success message for newly generated images
          if (generateNewImage) {
            toast.success('AI image generated and added to your post!')
          }

          if (newMediaFile.preview?.startsWith('blob:')) {
            URL.revokeObjectURL(newMediaFile.preview)
          }
        } catch (uploadError) {
          console.error('Error uploading refined image:', uploadError)
          toast.error(`Failed to upload refined image: ${uploadError instanceof Error ? uploadError.message : 'Unknown error'}`)
        }
      }

      if (mode === 'review') {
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
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    // Build final text by accepting all pending chunks
    const finalText = rebuildTextFromChunks(suggestions.chunks)

    // Update editContent immediately
    setEditContent(finalText.trim())

    // Clear suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.delete(postId)
      return newMap
    })

    // Get current media URLs
    const mediaUrls = mode === 'compose' 
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))

    // Update draft if in compose mode
    if (mode === 'compose' && onDraftUpdate && draftPost) {
      try {
        await onDraftUpdate({
          content: { ...draftPost.content, text: finalText.trim() }
        })
        toast.success('All changes applied successfully!')
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error('Failed to save changes')
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        const response = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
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
          toast.success('All changes applied successfully!')
        } else {
          toast.error('Failed to apply changes')
        }
      } catch (error) {
        console.error('Error applying changes:', error)
        toast.error('Failed to apply changes')
      }
    }
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts])

  // Handle discard all changes
  const handleDiscardAll = React.useCallback(async (postId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    // Get original text
    const originalText = suggestions.original

    // Clear suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.delete(postId)
      return newMap
    })

    // Restore original text
    setEditContent(originalText)

    // Get current media URLs
    const mediaUrls = mode === 'compose' 
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))

    // Update draft if in compose mode
    if (mode === 'compose' && onDraftUpdate && draftPost) {
      try {
        await onDraftUpdate({
          content: { ...draftPost.content, text: originalText.trim() }
        })
        toast.success('All changes discarded')
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error('Failed to discard changes')
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        const response = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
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
          toast.success('All changes discarded')
        } else {
          toast.error('Failed to discard changes')
        }
      } catch (error) {
        console.error('Error discarding changes:', error)
        toast.error('Failed to discard changes')
      }
    }
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts])

  // Handle chunk discard
  const handleDiscardChunk = React.useCallback(async (postId: string, chunkId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      const current = prev.get(postId)
      if (!current) return newMap

      const chunkIndex = current.chunks.findIndex(c => c.id === chunkId)
      if (chunkIndex === -1) return newMap

      let updatedChunks: typeof current.chunks

      // When discarding an added chunk:
      // 1. Remove the added chunk completely (green highlight disappears)
      // 2. Convert the immediately preceding removed chunk to unchanged (red strikethrough becomes normal text, no highlight)
      //    This restores the original text that was proposed for removal
      if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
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

      // Check if all changes are now accepted
      const allAccepted = !updatedChunks.some(c => c.type === 'added' && c.accepted !== true)

      // Rebuild editable text
      const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)

      // Update suggestions
      const updatedSuggestions: TextSuggestions = {
        original: current.original,
        refined: current.refined,
        chunks: updatedChunks,
        platformKey: current.platformKey
      }
      newMap.set(postId, updatedSuggestions)

      // Update editContent
      setEditContent(rebuiltEditableText)

      // Update draft in compose mode (always, not just when all accepted)
      if (mode === 'compose' && onDraftUpdate && draftPost) {
        // Update draft with current text (async, don't await in setState callback)
        onDraftUpdate({
          content: { ...draftPost.content, text: rebuiltEditableText.trim() }
        }).catch((error) => {
          console.error('Error updating draft:', error)
          toast.error('Failed to save changes')
        })
      }

      // If all accepted, clear suggestions
      if (allAccepted) {
        if (mode === 'compose') {
          // Clear suggestions after a short delay
          setTimeout(() => {
            setTextSuggestions(prev => {
              const finalMap = new Map(prev)
              finalMap.delete(postId)
              return finalMap
            })
          }, 100)
          toast.success('All changes accepted!')
        } else if (mode === 'review') {
          // In review mode, save to post
          const mediaUrls = editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
            ? keptMediaUrls
            : (displayPost?.content?.mediaUrls || [])
          
          fetch('/api/posts/update', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              postId,
              content: {
                text: rebuiltEditableText.trim(),
                mediaUrls: mediaUrls
              },
              textSuggestions: null,
              userId: user?.uid
            })
          }).then(async () => {
            await refreshPosts()
            setTimeout(() => {
              setTextSuggestions(prev => {
                const finalMap = new Map(prev)
                finalMap.delete(postId)
                return finalMap
              })
            }, 100)
            toast.success('All changes accepted!')
          }).catch((error) => {
            console.error('Error updating post:', error)
            toast.error('Failed to save changes')
          })
        }
      }

      return newMap
    })
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts])

  // Handle chunk acceptance
  const handleAcceptChunk = React.useCallback(async (postId: string, chunkId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      const current = prev.get(postId)
      if (!current) return prev

      const chunkIndex = current.chunks.findIndex(c => c.id === chunkId)
      if (chunkIndex === -1) return prev

      let updatedChunks: typeof current.chunks

      // When accepting an added chunk:
      // 1. Remove the immediately preceding removed chunk if it exists
      // 2. Convert the added chunk to unchanged
      if (chunkIndex > 0 && current.chunks[chunkIndex - 1].type === 'removed') {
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

      // Check if all changes are now accepted
      const allAccepted = !updatedChunks.some(c => c.type === 'added' && c.accepted !== true)

      // Rebuild editable text
      const rebuiltEditableText = rebuildTextFromChunks(updatedChunks)

      // Update suggestions
      const updatedSuggestions: TextSuggestions = {
        original: current.original,
        refined: current.refined,
        chunks: updatedChunks,
        platformKey: current.platformKey
      }
      newMap.set(postId, updatedSuggestions)

      // Update editContent
      setEditContent(rebuiltEditableText)

      // If all accepted, update draft and clear suggestions
      if (allAccepted && mode === 'compose' && onDraftUpdate && draftPost) {
        // Update draft with final text (async, don't await in setState callback)
        onDraftUpdate({
          content: { ...draftPost.content, text: rebuiltEditableText.trim() }
        }).then(() => {
          // Clear suggestions after a short delay
          setTimeout(() => {
            setTextSuggestions(prev => {
              const finalMap = new Map(prev)
              finalMap.delete(postId)
              return finalMap
            })
          }, 100)
          
          toast.success('All changes accepted!')
        }).catch((error) => {
          console.error('Error updating draft:', error)
          toast.error('Failed to save changes')
        })
      }

      return newMap
    })
  }, [textSuggestions, mode, draftPost, onDraftUpdate])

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

  // In compose mode, use keptMediaUrls or draftPost media, otherwise use post media
  // Also include blob URLs and Firebase URLs from newMediaFiles for preview
  const currentMediaUrls = React.useMemo(() => {
    // Helper to normalize URLs for comparison (remove query params and fragments)
    const normalizeUrl = (url: string) => url.split('?')[0].split('#')[0]
    
    const baseUrls = mode === 'compose' 
      ? (keptMediaUrls.length > 0 ? keptMediaUrls : (draftPost?.content?.mediaUrls || []))
      : (editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
          ? keptMediaUrls
          : (displayPost?.content?.mediaUrls || []))
    
    // Add blob URLs and Firebase URLs from newMediaFiles for preview
    // Blob URLs are temporary until uploaded, Firebase URLs are workspace media that was just selected
    const blobUrls = newMediaFiles
      .map(f => f.preview)
      .filter((url): url is string => !!url && url.startsWith('blob:'))
    
    const firebaseUrlsFromNewFiles = newMediaFiles
      .map(f => f.firebaseUrl || (f.preview && f.preview.startsWith('http') ? f.preview : null))
      .filter((url): url is string => !!url && (url.startsWith('http') || url.startsWith('https')))
    
    // Combine base URLs with new media, avoiding duplicates using normalized URLs
    const normalizedBaseUrls = new Set(baseUrls.map(normalizeUrl))
    const uniqueFirebaseUrls = firebaseUrlsFromNewFiles.filter(url => 
      !normalizedBaseUrls.has(normalizeUrl(url))
    )
    
    return [...baseUrls, ...uniqueFirebaseUrls, ...blobUrls]
  }, [mode, keptMediaUrls, draftPost?.content?.mediaUrls, editingPost?.id, displayPost?.id, displayPost?.content?.mediaUrls, newMediaFiles])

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

  return (
    <div className="flex gap-0 items-center h-full">
      {/* Left Column: Post Card */}
      <div className={`transition-all duration-300 flex-1 min-w-0 ${
        previewVisible ? 'max-w-5xl' : 'w-full'
      }`}>
        <Card className="bg-white border border-gray-300">
          <CardContent className="p-6">
            <div className="space-y-4">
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
                  setEditPlatforms(prev => {
                    const updated = prev.filter(p => p !== platformOrId)
                    // Sync to parent draft in compose mode - pass account IDs directly to preserve multiple accounts from same platform
                    if (mode === 'compose' && onDraftUpdate && draftPost) {
                      // Pass account IDs directly instead of converting to platform names
                      // This preserves the distinction between multiple accounts from the same platform
                      onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
                    }
                    return updated
                  })
                }}
                onPlatformAdd={(platformId) => {
                  // Find the account to get platform name
                  const account = socialAccounts.find(acc => acc.id === platformId)
                  if (!account) {
                    setEditPlatforms(prev => {
                      const updated = [...prev, platformId]
                      // Sync to parent draft in compose mode - pass account IDs directly to preserve multiple accounts from same platform
                      if (mode === 'compose' && onDraftUpdate && draftPost) {
                        // Pass account IDs directly instead of converting to platform names
                        // This preserves the distinction between multiple accounts from the same platform
                        onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
                      }
                      return updated
                    })
                    return
                  }

                  // Validate platform can be selected based on media requirements
                  const validation = canSelectPlatform(account.platform, keptMediaUrls, newMediaFiles)
                  if (!validation.canSelect) {
                    toast.error(validation.reason || `Cannot select ${account.platform}`)
                    return
                  }

                  setEditPlatforms(prev => {
                    const updated = [...prev, platformId]
                    // Sync to parent draft in compose mode - pass account IDs directly to preserve multiple accounts from same platform
                    if (mode === 'compose' && onDraftUpdate && draftPost) {
                      // Pass account IDs directly instead of converting to platform names
                      // This preserves the distinction between multiple accounts from the same platform
                      onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
                    }
                    return updated
                  })
                }}
                showAvailablePlatforms={showAvailablePlatforms}
                onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
                canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, newMediaFiles)}
              />

              {/* Post Content */}
              {(() => {
                const postId = post?.id || draftPost?.id || 'draft-preview'
                const isGenerating = isGeneratingAI.get(postId) || false
                const refinementMode = refinementModes.get(postId)
                const hasExistingText = editContent.trim().length > 0
                const isRefiningText = isGenerating && hasExistingText && refinementMode === 'text'
                const suggestions = textSuggestions.get(postId)
                const hasPending = hasPendingChanges(suggestions)

                // Show centered loading when generating text refinement
                if (isRefiningText) {
                  return (
                    <div className="border border-gray-300 bg-gray-200 rounded-lg p-4 pr-0 relative min-h-[350px] flex items-center justify-center">
                      <div className="flex flex-col items-center gap-3">
                        <Loader2 className="h-8 w-8 animate-spin text-gray-600" />
                        <p className="text-gray-600 text-sm font-medium">Refining content...</p>
                      </div>
                    </div>
                  )
                }

                // Show suggestions if available (even if all accepted, to show the consolidated view)
                if (suggestions && suggestions.chunks.length > 0) {
                  return (
                    <div className="border border-gray-300 bg-gray-100 rounded-lg p-4 pr-0 relative">
                      <TextSuggestionsView
                        suggestions={suggestions}
                        onAcceptChunk={(chunkId) => handleAcceptChunk(postId, chunkId)}
                        onDiscardChunk={(chunkId) => handleDiscardChunk(postId, chunkId)}
                        onAcceptAll={hasPending ? () => handleAcceptAll(postId) : undefined}
                        onDiscardAll={hasPending ? () => handleDiscardAll(postId) : undefined}
                        hasPendingChanges={hasPending}
                      />
                    </div>
                  )
                }

                // Show normal editor
                return (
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
                        
                        // Include Firebase URLs from keptMediaUrls and blob URLs from newMediaFiles
                        // Blob URLs need to be preserved so they don't disappear when typing
                        const firebaseUrls = keptMediaUrls.filter(url => 
                          !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
                        )
                        const blobUrls = newMediaFiles
                          .map(f => f.preview)
                          .filter((url): url is string => !!url && url.startsWith('blob:'))
                        const mediaUrlsToSave = [...firebaseUrls, ...blobUrls]
                        
                        onDraftUpdate({ 
                          content: { ...draftPost.content, text: newValue, mediaUrls: mediaUrlsToSave },
                          platformTexts: platformTexts
                        })
                      }
                    }}
                    maxLength={3000}
                    placeholder="Post content..."
                    isGenerating={isGenerating && !isRefiningText}
                  />
                )
              })()}

              {/* Media Carousel - Always show in compose mode, or when there's media */}
              {(mode === 'compose' || currentMediaUrls.length > 0 || newMediaFiles.length > 0) && (() => {
                const postId = post?.id || draftPost?.id || 'draft-preview'
                const currentRefinementMode = refinementModes.get(postId)
                const isImageRefinementMode = currentRefinementMode === 'image'
                const selectedImageUrl = selectedImageForRefinement.get(postId)?.original
                
                // Filter out URLs from keptMediaUrls that are already in newMediaFiles to prevent duplication
                const normalizeUrl = (url: string) => url.split('?')[0].split('#')[0]
                const newMediaUrlsSet = new Set(
                  newMediaFiles
                    .map(f => f.firebaseUrl || (f.preview && f.preview.startsWith('http') ? f.preview : null))
                    .filter((url): url is string => !!url && (url.startsWith('http') || url.startsWith('https')))
                    .map(normalizeUrl)
                )
                const filteredKeptMediaUrls = keptMediaUrls.filter(url => 
                  !newMediaUrlsSet.has(normalizeUrl(url))
                )
                
                return (
                  <MediaCarousel
                    mediaUrls={filteredKeptMediaUrls}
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
                    isImageRefinementMode={isImageRefinementMode}
                    selectedImageForRefinement={selectedImageUrl}
                    onSelectImageForRefinement={(imageUrl) => {
                      const newSelection = new Map(selectedImageForRefinement)
                      const existing = selectedImageForRefinement.get(postId)
                      newSelection.set(postId, { original: imageUrl, refined: existing?.refined })
                      setSelectedImageForRefinement(newSelection)
                    }}
                  />
                )
              })()}

              {/* Refine Section */}
              {(post || mode === 'compose') && (
                <RefineSection
                  postId={post?.id || draftPost?.id || 'draft-preview'}
                  content={editContent}
                  mediaUrls={currentMediaUrls}
                  refinementMode={refinementModes.get(post?.id || draftPost?.id || 'draft-preview') || 'text'}
                  aiPrompt={aiPrompts.get(post?.id || draftPost?.id || 'draft-preview') || ''}
                  isGenerating={isGeneratingAI.get(post?.id || draftPost?.id || 'draft-preview') || false}
                  mode={mode}
                  onRefinementModeChange={(mode) => {
                    const postId = post?.id || draftPost?.id || 'draft-preview'
                    const newModes = new Map(refinementModes)
                    newModes.set(postId, mode)
                    setRefinementModes(newModes)
                    
                    // Auto-select first image if none selected when switching to image mode
                    if (mode === 'image' && !selectedImageForRefinement.get(postId)) {
                      const firstImageUrl = currentMediaUrls.find(url => {
                        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                        return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                               /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                               url.includes('image') ||
                               url.includes('generated-image')
                      })
                      if (firstImageUrl) {
                        const newSelection = new Map(selectedImageForRefinement)
                        newSelection.set(postId, { original: firstImageUrl })
                        setSelectedImageForRefinement(newSelection)
                      }
                    }
                  }}
                  onPromptChange={(prompt) => {
                    const postId = post?.id || draftPost?.id || 'draft-preview'
                    const newPrompts = new Map(aiPrompts)
                    newPrompts.set(postId, prompt)
                    setAiPrompts(newPrompts)
                  }}
                  onPromptSubmit={() => {
                    const postId = post?.id || draftPost?.id || 'draft-preview'
                    const prompt = aiPrompts.get(postId) || ''
                    if (prompt.trim()) {
                      handleAIPrompt(postId, prompt)
                    }
                  }}
                  selectedImageForRefinement={selectedImageForRefinement.get(post?.id || draftPost?.id || 'draft-preview')}
                  onImageSelectForRefinement={(imageUrl) => {
                    const postId = post?.id || draftPost?.id || 'draft-preview'
                    const newSelection = new Map(selectedImageForRefinement)
                    const existing = selectedImageForRefinement.get(postId)
                    newSelection.set(postId, { original: imageUrl, refined: existing?.refined })
                    setSelectedImageForRefinement(newSelection)
                  }}
                />
              )}

              {/* Compose Page Actions */}
              <ComposeActions
                mode={mode}
                publishMode={publishMode}
                scheduledDate={scheduledDate}
                scheduledTime={scheduledTime}
                editDate={editDate}
                editTime={editTime}
                isSavingDraft={isSavingDraft}
                isPosting={isPosting}
                previewTheme={previewTheme}
                onShowDraftSelection={onShowDraftSelection}
                onSaveDraft={onSaveDraft}
                onPostNow={onPostNow}
                onSchedule={onSchedule}
                onPublishModeChange={onPublishModeChange}
                onPreviewThemeChange={setPreviewTheme}
                onScheduledDateChange={onScheduledDateChange}
                onScheduledTimeChange={onScheduledTimeChange}
                onEditDateChange={setEditDate}
                onEditTimeChange={setEditTime}
                onDateTimeUpdate={(date, time) => {
                  if (post) {
                    handleDateTimeUpdate(post.id, date, time)
                  }
                }}
                isLoadingDrafts={isLoadingDrafts}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Right Column: Phone Preview */}
      {displayPost && (() => {
        const postId = post?.id || draftPost?.id || 'draft-preview'
        const suggestions = textSuggestions.get(postId)
        
        // Build consolidated text from suggestions if available
        // This shows all proposed changes (accepted + pending) in the preview
        let previewText = editContent
        if (suggestions && suggestions.chunks.length > 0) {
          previewText = rebuildTextFromChunks(suggestions.chunks)
        }
        
        return (
          <MobilePreview
            post={mode === 'compose' ? {
              ...(draftPost || displayPost),
              content: {
                ...(draftPost || displayPost).content,
                text: previewText,
                mediaUrls: currentMediaUrls
              },
              platforms: editPlatforms as ('x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest')[],
              platformTexts: draftPost?.platformTexts || displayPost?.platformTexts
            } as ScheduledPost : {
              ...displayPost,
              content: {
                ...displayPost.content,
                text: previewText,
                mediaUrls: currentMediaUrls
              }
            }}
            socialAccounts={socialAccounts}
            selectedPlatformForView={selectedPlatformForView.get(displayPost?.id || '')}
            theme={previewTheme}
            onThemeChange={setPreviewTheme}
            isVisible={previewVisible}
            onToggleVisibility={() => setPreviewVisible(!previewVisible)}
          />
        )
      })()}

      {/* Media Selection Dialog */}
      <MediaSelectionDialog
        open={mediaSelectionDialogOpen}
        onOpenChange={setMediaSelectionDialogOpen}
        onSelectMedia={(newFiles) => {
          const filesToAdd: MediaFile[] = []
          
          newFiles.forEach(file => {
            if (file.firebaseUrl) {
              // Existing workspace media - convert to MediaFile and add to newMediaFiles
              // This ensures new media always appears at the rightmost position
              // Check if URL is already in keptMediaUrls (existing media) or newMediaFiles (newly added)
              const isInKeptUrls = keptMediaUrls.includes(file.firebaseUrl)
              const isInNewFiles = newMediaFiles.some(f => f.firebaseUrl === file.firebaseUrl || f.preview === file.firebaseUrl)
              
              if (!isInKeptUrls && !isInNewFiles) {
                // This is new workspace media - add to newMediaFiles so it appears at the rightmost position
                filesToAdd.push(file)
              }
            } else if (file.preview) {
              // New file from local computer - add to newMediaFiles
              filesToAdd.push(file)
            }
          })
          
          // Filter out duplicates by checking preview URL and firebaseUrl
          const existingPreviews = new Set(newMediaFiles.map(f => f.preview).filter(Boolean))
          const existingFirebaseUrls = new Set(newMediaFiles.map(f => f.firebaseUrl).filter(Boolean))
          const uniqueFilesToAdd = filesToAdd.filter(f => {
            const preview = f.preview
            const firebaseUrl = f.firebaseUrl
            return !(preview && existingPreviews.has(preview)) && 
                   !(firebaseUrl && existingFirebaseUrls.has(firebaseUrl))
          })
          
          // Add all new media (both workspace and local) to newMediaFiles
          // This ensures they appear at the rightmost position in the carousel
          if (uniqueFilesToAdd.length > 0) {
            setNewMediaFiles(prev => [...prev, ...uniqueFilesToAdd])
            
            // Update draft with all media URLs (both Firebase URLs and blob URLs)
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              const updatedNewFiles = [...newMediaFiles, ...uniqueFilesToAdd]
              const blobUrls = updatedNewFiles
                .map(f => f.preview)
                .filter((url): url is string => !!url && url.startsWith('blob:'))
              const firebaseUrlsFromNewFiles = updatedNewFiles
                .map(f => f.firebaseUrl)
                .filter((url): url is string => !!url && (url.startsWith('http') || url.startsWith('https')))
              const firebaseUrlsFromKept = keptMediaUrls.filter(url => 
                !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https'))
              )
              // Combine: existing kept URLs first, then new Firebase URLs, then blob URLs
              const mediaUrlsToSave = [...firebaseUrlsFromKept, ...firebaseUrlsFromNewFiles, ...blobUrls]
              onDraftUpdate({ 
                content: { 
                  ...draftPost.content, 
                  mediaUrls: mediaUrlsToSave
                } 
              })
            }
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
