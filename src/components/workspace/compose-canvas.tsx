'use client'

import React from 'react'
import { FileText, Image as ImageIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { useSidebar } from '@/components/ui/sidebar'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { MediaFile } from '@/components/ui/media-upload'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { PostContentEditor } from './compose/post-content-editor'
import { MediaCarousel } from './compose/media-carousel'
import { ComposeSidebar } from './compose/compose-sidebar'
import { DraftSelectionDialog } from './compose/draft-selection-dialog'
import { TextSuggestionsView } from './compose/text-suggestions-view'
import { ValidationBar } from './compose/validation-bar'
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
  composeMode?: 'reels-shorts' | 'posts'
  onComposeModeChange?: (mode: 'reels-shorts' | 'posts') => void
  // Review mode props
  reviewDecision?: 'approve' | 'draft' | 'discard' | null
  onApprove?: () => void
  onMarkAsDraft?: () => void
  onDiscard?: () => void
  onClearDecision?: () => void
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
  composeMode,
  onComposeModeChange,
  // Review mode props
  reviewDecision,
  onApprove,
  onMarkAsDraft,
  onDiscard,
  onClearDecision,
}: ComposeCanvasProps) {
  const tMedia = useTranslations('compose.editor.media')
  const tToasts = useTranslations('toasts.common')
  const { state: sidebarState } = useSidebar()
  const isSidebarCollapsed = sidebarState === 'collapsed'
  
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
  // Track textarea height to maintain it when showing suggestions
  const textareaHeightRef = React.useRef<Map<string, number>>(new Map())
  // Refs to access current values in useEffect without causing dependency issues
  const keptMediaUrlsRef = React.useRef(keptMediaUrls)
  
  // Sync editPlatforms when initialPlatforms changes (e.g., when draftPost is cleared after successful post)
  React.useEffect(() => {
    setEditPlatforms(initialPlatforms)
  }, [initialPlatforms])
  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = React.useState(false)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[] | null>(null)
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [refinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map())
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [aiPrompts, setAiPrompts] = React.useState<Map<string, string>>(new Map())
  const [isGeneratingAI, setIsGeneratingAI] = React.useState<Map<string, boolean>>(new Map())
  const [selectedImageForRefinement, setSelectedImageForRefinement] = React.useState<Map<string, { original: string, refined?: string }>>(new Map()) // Post ID -> { original image URL, optional refined image URL }
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, TextSuggestions>>(new Map()) // Post ID -> text suggestions with diff chunks
  const [isContentValid, setIsContentValid] = React.useState(true)


  // Helper function to check if image media is present
  const hasImageMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasImages = keptUrls.some(url => {
      if (!url) return false
      
      try {
        // Extract path before query parameters for Firebase Storage URLs
        const urlWithoutQuery = url.split('?')[0]
        
        // Decode URL-encoded path to properly detect file extensions
        // Firebase Storage URLs have encoded paths like: .../o/workspaces%2Fid%2Fmedia%2Ffile.png
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          // If decoding fails, use original URL
          decodedUrl = urlWithoutQuery
        }
        
        const type = detectMediaTypeFromPath(decodedUrl)
        // Also check if URL contains image extension anywhere (for Firebase Storage URLs)
        // Check both encoded and decoded versions
        const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(url)
        return type === 'image' || hasImageExtension
      } catch {
        // If URL parsing fails, check for image extensions in the raw URL
        return /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(url)
      }
    }) || newFiles.some(file => {
      return file.file.type.startsWith('image/')
    })
    
    return hasImages
  }, [])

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

    // Instagram is always selectable - validation bar will warn if media is missing
    if (platform === 'instagram') {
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
  }, [hasImageMedia, hasVideoMedia])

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
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:useEffect-displayPost-sync',message:'Syncing editContent with displayPost',data:{displayPostId:displayPost.id,currentEditContentLength:editContent.length,postTextLength:getPostText(displayPost).length,textSuggestionsMapSize:textSuggestions.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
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
  }, [displayPost?.id, displayPost, getPostText, socialAccounts, mode, editContent.length, textSuggestions.size])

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
      // Filter out blob URLs - all media should be Firebase URLs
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
      const generateNewImage = !postText.trim() && refinementMode === 'image' // Generate image when in image mode with no content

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
            campaign: {
              name: campaign?.name || 'General Content',
              description: campaign?.description || '',
            },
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
          const imageResponse = await fetch('/api/ai/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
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
                // #region agent log
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleRefineImage-api-call',message:'handleRefineImage calling /api/posts/update',data:{postId:post.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
                // #endregion
                const response = await fetch('/api/posts/update', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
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
                // #region agent log
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleGenerateImage-api-call',message:'handleGenerateImage calling /api/posts/update',data:{postId:post.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
                // #endregion
                const response = await fetch('/api/posts/update', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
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
          
          // Show success message for image refinement or generation
          if (refineImage) {
            toast.success(tToasts('imageRefined'))
          } else if (generateNewImage) {
            toast.success(tToasts('aiImageGenerated'))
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
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    // Build final text by accepting all pending chunks
    const finalText = rebuildTextFromChunks(suggestions.chunks)

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-start',message:'handleAcceptAll called',data:{postId,finalTextLength:finalText.length,currentEditContentLength:editContent.length,hasSuggestions:!!suggestions,textSuggestionsMapSize:textSuggestions.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion

    // Update editContent immediately
    setEditContent(finalText.trim())

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-after-setEditContent',message:'After setEditContent',data:{postId,finalTextLength:finalText.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
    // #endregion

    // Clear suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.delete(postId)
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-clearing-suggestions',message:'Clearing textSuggestions',data:{postId,prevSize:prev.size,newMapSize:newMap.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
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
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error('Failed to save changes')
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        // #region agent log
        const callId = `handleAcceptAll-main-${Date.now()}-${postId}`;
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-main-api-call',message:'handleAcceptAll MAIN calling /api/posts/update',data:{callId,postId,textLength:finalText.trim().length,stackTrace:new Error().stack?.split('\n').slice(1,6).join('|')},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion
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
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-main-api-response',message:'/api/posts/update response from handleAcceptAll MAIN',data:{callId,postId,responseOk:response.ok,status:response.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion

        if (response.ok) {
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-before-refreshPosts',message:'Before refreshPosts',data:{postId,editContentLength:editContent.length,finalTextLength:finalText.trim().length,displayPostId:displayPost?.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
          // #endregion
          await refreshPosts()
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-after-refreshPosts',message:'After refreshPosts',data:{postId,editContentLength:editContent.length,displayPostId:displayPost?.id,displayPostTextLength:displayPost?.content?.text?.length||0},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'A'})}).catch(()=>{});
          // #endregion
        } else {
          toast.error(tToasts('failedApplyChanges'))
        }
      } catch (error) {
        console.error('Error applying changes:', error)
        toast.error(tToasts('failedApplyChanges'))
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, tToasts])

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
        toast.error(tToasts('failedDiscardChanges'))
      }
    } else if (mode === 'review') {
      // In review mode, save to post
      try {
        // #region agent log
        const callId = `handleDiscardAll-${Date.now()}-${postId}`;
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleDiscardAll-api-call',message:'handleDiscardAll calling /api/posts/update',data:{callId,postId,textLength:originalText.trim().length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
        // #endregion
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
          toast.error(tToasts('failedDiscardChanges'))
        }
      } catch (error) {
        console.error('Error discarding changes:', error)
        toast.error(tToasts('failedDiscardChanges'))
      }
    }
  }, [textSuggestions, mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, tToasts])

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
    // #region agent log
    handleAcceptAISuggestionCallCountRef.current += 1;
    const callId = `accept-${Date.now()}-${handleAcceptAISuggestionCallCountRef.current}`;
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-entry',message:'handleAcceptAISuggestion called - creating suggestions',data:{callId,callCount:handleAcceptAISuggestionCallCountRef.current,textLength:text.length,textPreview:text.substring(0,50),postId:displayPost?.id || draftPost?.id || 'draft-preview',mode,editContentLength:editContent.length,stackTrace:new Error().stack?.split('\n').slice(1,6).join('|')},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
    // #endregion
    
    const postId = displayPost?.id || draftPost?.id || 'draft-preview'
    const trimmedText = text.trim()
    const originalText = editContent

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-before-diff',message:'Before creating text diff',data:{originalTextLength:originalText.length,trimmedTextLength:trimmedText.length,postId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion

    // Create text diff to show suggestions
    const chunks = createTextDiff(originalText, trimmedText)

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-after-diff',message:'After creating text diff',data:{chunksCount:chunks.length,postId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion

    const suggestions: TextSuggestions = {
      original: originalText,
      refined: trimmedText,
      chunks: chunks,
    }

    // Update text suggestions to show the diff with modify suggestions
    setTextSuggestions(prev => {
      const newMap = new Map(prev)
      newMap.set(postId, suggestions)
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-setTextSuggestions',message:'Setting textSuggestions state',data:{postId,prevSize:prev.size,newMapSize:newMap.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
      // #endregion
      return newMap
    })

    // Update editContent to show the new text immediately (editor always editable)
    setEditContent(trimmedText)
    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-setEditContent',message:'Setting editContent state',data:{trimmedTextLength:trimmedText.length,postId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
    // #endregion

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
          content: { ...draftPost.content, text: trimmedText }
        })
      } catch (error) {
        console.error('Error updating draft:', error)
        toast.error('Failed to save changes')
      }
    } else if (mode === 'review' && displayPost) {
      // In review mode, save to post
      try {
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-api-call',message:'About to call /api/posts/update',data:{callId,postId:displayPost.id,textLength:trimmedText.length,mediaUrlsCount:mediaUrls.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
        // #endregion
        
        const response = await fetch('/api/posts/update', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: displayPost.id,
            content: {
              text: trimmedText,
              mediaUrls: mediaUrls
            },
            textSuggestions: suggestions,
            userId: user?.uid
          })
        })

        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAISuggestion-api-response',message:'/api/posts/update response received',data:{callId,postId:displayPost.id,responseOk:response.ok,status:response.status},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
        // #endregion

        if (response.ok) {
          await refreshPosts()
        } else {
          toast.error('Failed to save changes')
        }
      } catch (error) {
        console.error('Error saving changes:', error)
        toast.error('Failed to save changes')
      }
    }
  }, [mode, draftPost, onDraftUpdate, keptMediaUrls, editingPost, displayPost, user?.uid, refreshPosts, editContent])

  // Handle chunk discard
  const handleDiscardChunk = React.useCallback(async (postId: string, chunkId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleDiscardChunk-entry',message:'handleDiscardChunk called',data:{postId,chunkId,initialChunksCount:suggestions.chunks.length,initialAddedChunksCount:suggestions.chunks.filter(c=>c.type==='added'&&c.accepted!==true).length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
    // #endregion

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
      
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleDiscardChunk-after-update',message:'After chunk discard',data:{postId,chunkId,updatedChunksCount:updatedChunks.length,updatedAddedChunksCount:updatedChunks.filter(c=>c.type==='added'&&c.accepted!==true).length,allAccepted},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'D'})}).catch(()=>{});
      // #endregion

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
        } else if (mode === 'review') {
          // In review mode, save to post
          const mediaUrls = editingPost?.id === displayPost?.id && keptMediaUrls.length > 0
            ? keptMediaUrls
            : (displayPost?.content?.mediaUrls || [])
          
          // #region agent log
          const callId = `handleAcceptAll-${Date.now()}-${postId}`;
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-api-call',message:'handleAcceptAll about to call /api/posts/update (ALL CHUNKS ACCEPTED)',data:{callId,postId,textLength:rebuiltEditableText.trim().length,mediaUrlsCount:mediaUrls.length,stackTrace:new Error().stack?.split('\n').slice(1,6).join('|')},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
          // #endregion
          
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
            // #region agent log
            fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptAll-api-response',message:'/api/posts/update response from handleAcceptAll',data:{callId,postId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
            // #endregion
            await refreshPosts()
            setTimeout(() => {
              setTextSuggestions(prev => {
                const finalMap = new Map(prev)
                finalMap.delete(postId)
                return finalMap
              })
            }, 100)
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

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptChunk-entry',message:'handleAcceptChunk called',data:{postId,chunkId,initialChunksCount:suggestions.chunks.length,initialAddedChunksCount:suggestions.chunks.filter(c=>c.type==='added'&&c.accepted!==true).length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
    // #endregion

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
      
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleAcceptChunk-after-update',message:'After chunk update',data:{postId,chunkId,updatedChunksCount:updatedChunks.length,updatedAddedChunksCount:updatedChunks.filter(c=>c.type==='added'&&c.accepted!==true).length,allAccepted},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
      // #endregion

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
      // #region agent log
      const callId = `handleSchedule-${Date.now()}`;
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:handleSchedule-api-call',message:'handleSchedule calling /api/posts/update',data:{callId},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H6'})}).catch(()=>{});
      // #endregion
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
        toast.success(tToasts('scheduleUpdated'))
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
    <div className="flex items-stretch h-full overflow-hidden mr-[448px]">
      {/* Left Column: Post Card */}
      <div className={`flex-1 min-w-0 flex flex-col overflow-hidden transition-all duration-200 ${
        isSidebarCollapsed 
          ? 'max-w-5xl xl:max-w-6xl 2xl:max-w-7xl pr-12' 
          : 'max-w-4xl xl:max-w-5xl 2xl:max-w-6xl pr-24'
      }`}>
        <div className="flex flex-col h-full px-0 gap-6">
          {/* Content Validation Bar - Show at top in both compose and review modes */}
          {(mode === 'compose' || mode === 'review') && (
            <ValidationBar
              content={editContent}
              mediaUrls={currentMediaUrls}
              selectedPlatforms={editPlatforms}
              socialAccounts={socialAccounts}
              platformTexts={displayPost?.platformTexts}
              onValidationChange={(hasErrors) => setIsContentValid(!hasErrors)}
            />
          )}

          <Card className="bg-white dark:bg-[#222222] border-0 shadow-none flex-1 min-h-0">
            <CardContent className="p-0 h-full flex flex-col">
              <div className="flex flex-col h-full gap-6">
                {/* Post Content */}
              {(() => {
                const postId = post?.id || draftPost?.id || 'draft-preview'
                const isGenerating = isGeneratingAI.get(postId) || false
                const refinementMode = refinementModes.get(postId) || 'text'
                const isRefiningText = isGenerating && refinementMode === 'text'
                const isRefiningImage = isGenerating && refinementMode === 'image'
                const suggestions = textSuggestions.get(postId)
                const hasPending = hasPendingChanges(suggestions)

                // #region agent log
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:render-suggestions-check',message:'Checking suggestions for render',data:{postId,hasSuggestions:!!suggestions,suggestionsChunksLength:suggestions?.chunks?.length||0,textSuggestionsMapSize:textSuggestions.size,hasPending},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'G'})}).catch(()=>{});
                // #endregion

                // Get saved height - lock it when suggestions exist to prevent height changes
                const savedHeight = textareaHeightRef.current.get(postId) || 500
                const hasAnySuggestions = suggestions && suggestions.chunks && suggestions.chunks.length > 0
                // Check for pending changes more carefully - ensure we have added chunks that aren't accepted
                const hasPendingAddedChunks = hasAnySuggestions && suggestions?.chunks?.some(c => c.type === 'added' && c.accepted !== true) || false
                // #region agent log
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:render-get-savedHeight',message:'Retrieved savedHeight for rendering',data:{postId,savedHeight,hasAnySuggestions,hasPending,hasPendingAddedChunks,suggestionsExists:!!suggestions,chunksLength:suggestions?.chunks?.length||0,addedChunksCount:suggestions?.chunks?.filter(c=>c.type==='added').length||0,refMapSize:textareaHeightRef.current.size,allRefHeights:Array.from(textareaHeightRef.current.entries())},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H5'})}).catch(()=>{});
                // #endregion

                // Show suggestions if available AND there are pending changes (in same location as editor)
                // Once all suggestions are resolved, automatically switch back to editable editor
                // Use hasPendingAddedChunks as the primary check since it's more explicit
                if (hasAnySuggestions && hasPendingAddedChunks) {
                  // #region agent log
                  fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:render-showing-suggestions',message:'Rendering TextSuggestionsView (pending changes)',data:{postId,chunksLength:suggestions.chunks.length,savedHeight,hasSuggestions:true},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'C'})}).catch(()=>{});
                  // #endregion
                  const suggestionsContainerHeight = savedHeight + 86
                  return (
                    <div 
                      className="border border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-[#222222] rounded-lg pt-4 px-4 pb-2 pr-0 relative overflow-visible flex flex-col"
                      style={{ 
                        height: `${suggestionsContainerHeight}px`,
                        minHeight: `${suggestionsContainerHeight}px`,
                        maxHeight: `${suggestionsContainerHeight}px`
                      }}
                    >
                      <TextSuggestionsView
                        suggestions={suggestions}
                        onAcceptChunk={(chunkId) => handleAcceptChunk(postId, chunkId)}
                        onDiscardChunk={(chunkId) => handleDiscardChunk(postId, chunkId)}
                        hasPendingChanges={hasPending}
                        minHeight={savedHeight}
                      />
                    </div>
                  )
                }

                // Show editor (editable) when no pending suggestions
                // #region agent log
                fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:render-showing-editor',message:'Rendering PostContentEditor (editable)',data:{postId,hasSuggestions:false,savedHeight,isGenerating,editContentLength:editContent.length,hasAnySuggestions},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B'})}).catch(()=>{});
                // #endregion
                // Use fixed height to match suggestions container height
                const editorContainerHeight = savedHeight + 86
                return (
                  <div 
                    className="flex flex-col"
                    style={{ height: `${editorContainerHeight}px`, minHeight: `${editorContainerHeight}px`, maxHeight: `${editorContainerHeight}px` }}
                  >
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
                    isGenerating={isRefiningText && !isRefiningImage}
                    refinementMode={refinementMode}
                    onHeightChange={(height) => {
                      // #region agent log
                      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:onHeightChange',message:'onHeightChange callback called',data:{postId,height,hasAnySuggestions,currentSavedHeight:textareaHeightRef.current.get(postId),willUpdate:!hasAnySuggestions},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
                      // #endregion
                      // Only allow height changes when there are no suggestions to maintain consistent height
                      if (!hasAnySuggestions) {
                        textareaHeightRef.current.set(postId, height)
                        // #region agent log
                        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'compose-canvas.tsx:onHeightChange-updated',message:'Updated textareaHeightRef',data:{postId,newHeight:height,refMapSize:textareaHeightRef.current.size},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
                        // #endregion
                      }
                    }}
                    initialHeight={savedHeight}
                    // Draft actions - only show in compose mode
                    onShowDraftSelection={mode === 'compose' ? onShowDraftSelection : undefined}
                    onSaveDraft={mode === 'compose' ? onSaveDraft : undefined}
                    isSavingDraft={mode === 'compose' ? isSavingDraft : false}
                    isLoadingDrafts={mode === 'compose' ? isLoadingDrafts : false}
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
                  <div className="flex-[1] min-h-0 flex flex-col">
                  <div className="flex flex-col gap-3 h-full">
                    {/* Media Section Header */}
                    <div className="flex items-center gap-2 px-1">
                      <div className="flex items-center gap-2 text-palette-dark dark:text-palette-cream">
                        <div className="p-1.5 rounded-md bg-palette-orange/10 dark:bg-palette-orange/20 border border-palette-orange/20 dark:border-palette-orange/30">
                          <ImageIcon className="h-4 w-4 text-palette-orange" />
                        </div>
                        <div className="flex flex-col">
                          <label className="text-sm font-semibold text-palette-dark dark:text-palette-cream leading-tight">
                            {tMedia('title')}
                          </label>
                          <span className="text-xs text-palette-dark/60 dark:text-palette-cream/60 font-normal">
                            {tMedia('subtitle')}
                          </span>
                        </div>
                      </div>
                    </div>
                    
                    <MediaCarousel
                    mediaUrls={keptMediaUrls}
                    newMediaFiles={[]}
                    onMediaUrlsChange={(urls) => {
                      setKeptMediaUrls(urls)
                      if (mode === 'compose' && onDraftUpdate && draftPost) {
                        onDraftUpdate({ 
                          content: { ...draftPost.content, mediaUrls: urls }
                        })
                      }
                    }}
                    onNewMediaFilesChange={() => {}}
                    onMediaClick={(urls, index) => {
                      setSelectedMediaUrls(urls)
                      setSelectedMediaIndex(index)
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
              </div>
            </CardContent>
          </Card>

        </div>
      </div>

      {/* Right Sidebar: Preview and Schedule */}
      {displayPost && (
        <ComposeSidebar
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
          onShowDraftSelection={onShowDraftSelection}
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
          isLoadingDrafts={isLoadingDrafts}
          post={post}
          onDateTimeUpdateForPost={handleDateTimeUpdate}
          workspaceId={workspaceId}
          onAcceptAISuggestion={handleAcceptAISuggestion}
          onMediaUpdate={handleMediaUpdate}
          onAcceptAllSuggestions={(postId) => handleAcceptAll(postId)}
          onDiscardAllSuggestions={(postId) => handleDiscardAll(postId)}
          onPlatformSelect={(platformId) => {
            const postId = displayPost?.id || draftPost?.id || 'draft-preview'
            setSelectedPlatformForView(prev => {
              const newMap = new Map(prev)
              newMap.set(postId, platformId)
              return newMap
            })
            if (mode === 'compose' && onDraftUpdate && draftPost) {
              // This allows the selection to persist
            }
          }}
          onPlatformRemove={(platformOrId) => {
            setEditPlatforms(prev => {
              const updated = prev.filter(p => p !== platformOrId)
              if (mode === 'compose' && onDraftUpdate && draftPost) {
                onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
              }
              return updated
            })
          }}
          onPlatformAdd={(platformId) => {
            const account = socialAccounts.find(acc => acc.id === platformId)
            if (!account) {
              setEditPlatforms(prev => {
                const updated = [...prev, platformId]
                if (mode === 'compose' && onDraftUpdate && draftPost) {
                  onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
                }
                return updated
              })
              return
            }

            // Instagram is always selectable - validation bar will warn if media is missing
            const isInstagram = account.platform.toLowerCase() === 'instagram'
            if (!isInstagram) {
              const validation = canSelectPlatform(account.platform, keptMediaUrls, [])
              if (!validation.canSelect) {
                toast.error(validation.reason || `Cannot select ${account.platform}`)
                return
              }
            }

            setEditPlatforms(prev => {
              const updated = [...prev, platformId]
              if (mode === 'compose' && onDraftUpdate && draftPost) {
                onDraftUpdate({ platforms: updated as unknown as ScheduledPost['platforms'] }).catch(console.error)
              }
              return updated
            })
          }}
          showAvailablePlatforms={showAvailablePlatforms}
          onToggleAvailablePlatforms={() => setShowAvailablePlatforms(!showAvailablePlatforms)}
          canSelectPlatform={(platform: string) => canSelectPlatform(platform, keptMediaUrls, [])}
          hasPlatformTexts={!!(displayPost?.platformTexts && Object.keys(displayPost.platformTexts).length > 0)}
          platformTexts={displayPost?.platformTexts}
          isContentValid={mode === 'compose' ? isContentValid : true}
          reviewDecision={reviewDecision}
          onApprove={onApprove}
          onMarkAsDraft={onMarkAsDraft}
          onDiscard={onDiscard}
          onClearDecision={onClearDecision}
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
                  headers: { 'Content-Type': 'application/json' },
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

      {/* Media Preview Dialog */}
      {selectedMediaUrls && selectedMediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={selectedMediaUrls}
          initialIndex={selectedMediaIndex}
          open={!!selectedMediaUrls}
          onOpenChange={(open) => !open && setSelectedMediaUrls(null)}
        />
      )}

      {/* Post Details Modal */}
      {selectedPostForPreview && (
        <PostDetailsModal
          post={selectedPostForPreview}
          campaign={campaign || undefined}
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
          campaigns={_campaigns}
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
      `}</style>
    </div>
  )
}
