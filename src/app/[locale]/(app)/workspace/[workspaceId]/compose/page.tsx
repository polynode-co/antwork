'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { MediaFile } from '@/components/ui/media-upload'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { ScheduledPost, BrandDNA } from '@/types/database'
import { toast } from 'sonner'
import { Save } from 'lucide-react'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'
import { AIContentModal, ImageGenerationOptions } from '@/components/workspace/compose/ai-content-modal'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useTranslations } from 'next-intl'
import { useSidebar } from '@/components/ui/sidebar'

export default function ComposePage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const { user } = useAuth()
  const tToasts = useTranslations('compose.toasts')
  const tUnsaved = useTranslations('compose.unsavedChanges')
  
  const { campaigns, currentWorkspace, refreshPosts, scheduledPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { state: sidebarState } = useSidebar()
  const isSidebarCollapsed = sidebarState === 'collapsed'

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  
  // Get workspace-specific posts (same source as posts page)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Storage key for compose state persistence
  const composeStateKey = `compose-state-${workspaceId}`

  // Load persisted compose state from localStorage
  const loadPersistedState = useCallback(() => {
    if (typeof window === 'undefined') return null
    try {
      const saved = localStorage.getItem(composeStateKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        // Only restore if it's recent (within last 24 hours)
        const savedTime = parsed.timestamp || 0
        const now = Date.now()
        if (now - savedTime < 24 * 60 * 60 * 1000) {
          return parsed
        }
      }
    } catch (error) {
      console.error('Error loading persisted compose state:', error)
    }
    return null
  }, [composeStateKey])

  // Save compose state to localStorage
  const savePersistedState = useCallback((state: {
    composeMode: 'reels-shorts' | 'posts'
    content: string
    mediaFiles: MediaFile[]
    workspaceMediaUrls: string[]
    selectedPlatforms: string[]
    publishMode: 'now' | 'schedule'
    scheduledDate: string
    scheduledTime: string
    selectedCampaign: string
    pinterestBoardIds?: Record<string, string>
    pinterestPinTitles?: Record<string, string>
    tiktokConfigs?: Record<string, { privacyLevel?: string; allowComments?: boolean }>
    instagramReelConfigs?: Record<string, { postToGrid?: boolean }>
    instagramFacebookPostConfigs?: Record<string, { publishType?: 'timeline' | 'story' }>
    youtubeConfigs?: Record<string, { privacyStatus?: string }>
    platformTexts?: Record<string, string>
    activeTab?: string
  }, currentDraftId?: string | null) => {
    if (typeof window === 'undefined') return
    try {
      // Convert MediaFile objects to a serializable format
      const serializableMediaFiles = state.mediaFiles.map(file => ({
        preview: file.preview,
        firebaseUrl: file.firebaseUrl,
        type: file.type,
        // Don't store File objects, just metadata
        fileName: file.file?.name || '',
        fileSize: file.file?.size || 0,
        fileType: file.file?.type || ''
      }))
      
      localStorage.setItem(composeStateKey, JSON.stringify({
        ...state,
        mediaFiles: serializableMediaFiles,
        timestamp: Date.now(),
        draftId: currentDraftId || null // Track which draft this state belongs to, if any
      }))
    } catch (error) {
      console.error('Error saving persisted compose state:', error)
    }
  }, [composeStateKey])

  // Clear persisted compose state
  const clearPersistedState = useCallback(() => {
    if (typeof window === 'undefined') return
    try {
      localStorage.removeItem(composeStateKey)
    } catch (error) {
      console.error('Error clearing persisted compose state:', error)
    }
  }, [composeStateKey])

  // Type for persisted media file structure
  type PersistedMediaFile = {
    preview?: string
    firebaseUrl?: string
    type: 'image' | 'video' | 'pdf' | 'other'
    fileName?: string
    fileSize?: number
    fileType?: string
  }

  // Initialize state from localStorage or defaults
  const persistedState = loadPersistedState()
  const [composeMode, setComposeMode] = useState<'reels-shorts' | 'posts'>(persistedState?.composeMode || 'posts')
  const [content, setContent] = useState(persistedState?.content || '')

  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>(() => {
    if (!persistedState?.mediaFiles) return []
    // Reconstruct MediaFile objects from persisted data
    // Note: File objects can't be restored, but preview URLs can be used
    return persistedState.mediaFiles.map((file: PersistedMediaFile) => ({
      file: new File([], file.fileName || 'media', { type: file.fileType }),
      preview: file.preview || file.firebaseUrl,
      type: file.type || 'image',
      firebaseUrl: file.firebaseUrl
    }))
  })
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(persistedState?.selectedPlatforms || [])
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>(persistedState?.publishMode || 'now')
  const [scheduledDate, setScheduledDate] = useState(persistedState?.scheduledDate || '')
  const [scheduledTime, setScheduledTime] = useState(persistedState?.scheduledTime || '')
  const [selectedCampaign, setSelectedCampaign] = useState(persistedState?.selectedCampaign || '')
  
  // Track Firebase URLs from workspace media (managed by ComposeCanvas, not in mediaFiles)
  const [workspaceMediaUrls, setWorkspaceMediaUrls] = useState<string[]>(persistedState?.workspaceMediaUrls || [])
  
  // Pinterest board selection state (accountId -> boardId)
  const [pinterestBoardIds, setPinterestBoardIds] = useState<Record<string, string>>(persistedState?.pinterestBoardIds || {})
  
  const handlePinterestBoardChange = useCallback((accountId: string, boardId: string) => {
    setPinterestBoardIds(prev => ({
      ...prev,
      [accountId]: boardId
    }))
  }, [])

  // Pinterest pin title state (accountId -> pinTitle)
  const [pinterestPinTitles, setPinterestPinTitles] = useState<Record<string, string>>(persistedState?.pinterestPinTitles || {})
  
  const handlePinterestPinTitleChange = useCallback((accountId: string, pinTitle: string) => {
    setPinterestPinTitles(prev => ({
      ...prev,
      [accountId]: pinTitle
    }))
  }, [])

  // TikTok configuration state (accountId -> { privacyLevel, allowComments })
  const [tiktokConfigs, setTiktokConfigs] = useState<Record<string, { privacyLevel?: string; allowComments?: boolean }>>(persistedState?.tiktokConfigs || {})
  
  const handleTiktokConfigChange = useCallback((accountId: string, config: { privacyLevel?: string; allowComments?: boolean }) => {
    setTiktokConfigs(prev => ({
      ...prev,
      [accountId]: {
        ...prev[accountId],
        ...config
      }
    }))
  }, [])

  // Instagram Reel configuration state (accountId -> { postToGrid })
  const [instagramReelConfigs, setInstagramReelConfigs] = useState<Record<string, { postToGrid?: boolean }>>(persistedState?.instagramReelConfigs || {})
  
  const handleInstagramReelConfigChange = useCallback((accountId: string, config: { postToGrid?: boolean }) => {
    setInstagramReelConfigs(prev => ({
      ...prev,
      [accountId]: {
        ...prev[accountId],
        ...config
      }
    }))
  }, [])

  // Instagram/Facebook Post configuration state (accountId -> { publishType })
  const [instagramFacebookPostConfigs, setInstagramFacebookPostConfigs] = useState<Record<string, { publishType?: 'timeline' | 'story' }>>(persistedState?.instagramFacebookPostConfigs || {})
  
  const handleInstagramFacebookPostConfigChange = useCallback((accountId: string, config: { publishType?: 'timeline' | 'story' }) => {
    setInstagramFacebookPostConfigs(prev => ({
      ...prev,
      [accountId]: {
        ...prev[accountId],
        ...config
      }
    }))
  }, [])

  // YouTube configuration state (accountId -> { privacyStatus })
  const [youtubeConfigs, setYoutubeConfigs] = useState<Record<string, { privacyStatus?: string }>>(persistedState?.youtubeConfigs || {})

  const handleYoutubeConfigChange = useCallback((accountId: string, config: { privacyStatus?: string }) => {
    setYoutubeConfigs(prev => ({
      ...prev,
      [accountId]: {
        ...prev[accountId],
        ...config
      }
    }))
  }, [])

  // Platform optimization state
  const [platformTexts, setPlatformTexts] = useState<Record<string, string>>(persistedState?.platformTexts || {})
  const [activeTab, setActiveTab] = useState<string>(persistedState?.activeTab || 'base')
  const [isOptimizingPlatforms] = useState(false)

  // Derive isPlatformOptimized from platformTexts (for backward compatibility with other parts of the app)
  const isPlatformOptimized = Object.keys(platformTexts).length > 0
  const removedPlatformTextsRef = useRef<Record<string, string>>({})

  // Handler for adding a platform tab
  const handleAddPlatformTab = useCallback((platformKey: string) => {
    const cachedText = removedPlatformTextsRef.current[platformKey]
    setPlatformTexts(prev => ({
      ...prev,
      [platformKey]: cachedText ?? content
    }))
    if (cachedText !== undefined) {
      delete removedPlatformTextsRef.current[platformKey]
    }
    setActiveTab(platformKey)
  }, [content])

  // Handler for removing a platform tab
  const handleRemovePlatformTab = useCallback((platformKey: string) => {
    setPlatformTexts(prev => {
      // Cache the optimized text before removing
      if (prev[platformKey] !== undefined) {
        removedPlatformTextsRef.current[platformKey] = prev[platformKey]
      }
      const rest = Object.fromEntries(Object.entries(prev).filter(([k]) => k !== platformKey))
      return rest
    })
    if (activeTab === platformKey) {
      setActiveTab('base')
    }
  }, [activeTab])

  // AI Content Modal state
  const [showAIContentModal, setShowAIContentModal] = useState(false)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)

  // Fetch brand DNA on mount
  useEffect(() => {
    const fetchBrandDna = async () => {
      if (!workspaceId) return
      try {
        // Fetch directly by document ID (workspaceId is the document ID)
        const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${workspaceId}`)

        if (brandDnaDoc.exists()) {
          setBrandDna(brandDnaDoc.data() as BrandDNA)
        }
      } catch (error) {
        console.error('Error fetching brand DNA:', error)
      }
    }
    fetchBrandDna()
  }, [workspaceId])

  // Handler for when single content is generated from AI modal
  // Uploads generated images to Firebase Storage (same approach as AI chat tab)
  const handleAIGenerateContent = useCallback(async (generatedContent: string, imageOptions?: ImageGenerationOptions) => {
    setContent(generatedContent)

    // Handle generated image if present - upload to Firebase Storage first (like AI chat tab)
    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage

        if (!user?.uid) {
          throw new Error('Not authenticated')
        }

        toast.info('Uploading image...')

        // Convert base64 to File (same pattern as AI chat tab)
        const byteCharacters = atob(base64Data)
        const byteNumbers = new Array(byteCharacters.length)
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i)
        }
        const byteArray = new Uint8Array(byteNumbers)
        const blob = new Blob([byteArray], { type: mimeType })
        const extension = mimeType.split('/')[1] || 'png'
        const file = new File([blob], `ai-generated-${Date.now()}.${extension}`, { type: mimeType })

        // Upload to Firebase Storage (same as AI chat tab)
        const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, file)

        // Save metadata to Firestore (same as AI chat tab)
        const { getAuth } = await import('firebase/auth')
        const auth = getAuth()
        const token = await auth.currentUser?.getIdToken()

        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            url: firebaseUrl,
            name: file.name,
            type: 'image',
            size: file.size,
            userId: user.uid,
            tags: ['ai-generated', 'compose']
          })
        })

        // Add the Firebase URL to workspaceMediaUrls (which feeds into draftPostForCanvas)
        setWorkspaceMediaUrls(prev => [...prev, firebaseUrl])

        toast.success(tToasts('contentAndImageGenerated'))
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success(tToasts('contentOptimizedSuccessfully'))
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success(tToasts('contentOptimizedSuccessfully'))
    }
  }, [tToasts, user?.uid, workspaceId])

  // Handler for when platform-specific content is generated from AI modal
  // Uploads generated images to Firebase Storage (same approach as AI chat tab)
  const handleAIGeneratePlatformContent = useCallback(async (generatedPlatformTexts: Record<string, string>, imageOptions?: ImageGenerationOptions) => {
    // Keep platform-name keys (lowercase) to match what platform-content-tabs expects
    const newPlatformTexts: Record<string, string> = {}
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      if (account) {
        const platformKey = account.platform.toLowerCase()
        if (generatedPlatformTexts[platformKey]) {
          newPlatformTexts[platformKey] = generatedPlatformTexts[platformKey]
        }
      }
    })

    // Set the platform texts (isPlatformOptimized is derived from platformTexts)
    setPlatformTexts(newPlatformTexts)
    // Set active tab to first platform in the generated texts
    const firstPlatformKey = Object.keys(newPlatformTexts)[0]
    if (firstPlatformKey) {
      setActiveTab(firstPlatformKey)
    }

    // Set base content to first platform's content if empty
    if (!content.trim() && Object.values(newPlatformTexts).length > 0) {
      setContent(Object.values(newPlatformTexts)[0])
    }

    // Handle generated image if present - upload to Firebase Storage first (like AI chat tab)
    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage

        if (!user?.uid) {
          throw new Error('Not authenticated')
        }

        toast.info('Uploading image...')

        // Convert base64 to File (same pattern as AI chat tab)
        const byteCharacters = atob(base64Data)
        const byteNumbers = new Array(byteCharacters.length)
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i)
        }
        const byteArray = new Uint8Array(byteNumbers)
        const blob = new Blob([byteArray], { type: mimeType })
        const extension = mimeType.split('/')[1] || 'png'
        const file = new File([blob], `ai-generated-${Date.now()}.${extension}`, { type: mimeType })

        // Upload to Firebase Storage (same as AI chat tab)
        const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, file)

        // Save metadata to Firestore (same as AI chat tab)
        const { getAuth } = await import('firebase/auth')
        const auth = getAuth()
        const token = await auth.currentUser?.getIdToken()

        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            url: firebaseUrl,
            name: file.name,
            type: 'image',
            size: file.size,
            userId: user.uid,
            tags: ['ai-generated', 'compose']
          })
        })

        // Add the Firebase URL to workspaceMediaUrls (which feeds into draftPostForCanvas)
        setWorkspaceMediaUrls(prev => [...prev, firebaseUrl])

        toast.success(tToasts('contentAndImageGenerated'))
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success(tToasts('contentOptimizedSuccessfully'))
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success(tToasts('contentOptimizedSuccessfully'))
    }
  }, [selectedPlatforms, socialAccounts, content, tToasts, user?.uid, workspaceId])

  // Initialize campaign from URL query parameter if present
  useEffect(() => {
    const campaignIdFromUrl = searchParams.get('campaignId')
    if (campaignIdFromUrl && workspaceCampaigns.some(c => c.id === campaignIdFromUrl)) {
      setSelectedCampaign(campaignIdFromUrl)
    }
  }, [searchParams, workspaceCampaigns])

  // Track if we've already loaded a post from URL to prevent reloading
  const loadedPostIdRef = React.useRef<string | null>(null)
  // Store raw platforms from loaded post to re-convert when socialAccounts loads
  const pendingRawPlatformsRef = React.useRef<ScheduledPost['platforms'] | null>(null)

  // Load post from URL query parameter if present
  useEffect(() => {
    const postIdFromUrl = searchParams.get('postId')
    const isReuse = searchParams.get('reuse') === 'true'
    
    if (!postIdFromUrl) {
      // Clear ref if no postId in URL
      loadedPostIdRef.current = null
      return
    }

    // Don't reload if we've already loaded this post
    if (loadedPostIdRef.current === postIdFromUrl) return

    // Find the post in workspace posts
    const postToLoad = workspacePosts.find(p => p.id === postIdFromUrl)
    
    const loadPost = (post: ScheduledPost) => {
      // Mark as loaded
      loadedPostIdRef.current = postIdFromUrl
      
      // If reusing, load content from any post status and create a new draft
      if (isReuse) {
        // Check if there's unsaved content before loading
        if (hasUnsavedContent()) {
          // Show confirmation dialog
          setPendingDraftToLoad(post)
          setIsPendingReuse(true)
          setShowUnsavedChangesDialog(true)
        } else {
          // Load content but don't keep the post ID (will create new draft when saved)
          performLoadDraft(post).then(() => {
            // Clear draft ID after loading so it saves as a new draft
            setDraftId(null)
          })
          // Remove the postId and reuse params from URL without reloading
          const newUrl = new URL(window.location.href)
          newUrl.searchParams.delete('postId')
          newUrl.searchParams.delete('reuse')
          window.history.replaceState({}, '', newUrl.toString())
        }
      } else {
        // Only load if post is draft or scheduled (can be edited)
        if (post.status === 'draft' || post.status === 'scheduled') {
          // Check if there's unsaved content before loading
          if (hasUnsavedContent()) {
            // Show confirmation dialog
            setPendingDraftToLoad(post)
            setShowUnsavedChangesDialog(true)
          } else {
            performLoadDraft(post)
          }
        } else {
          toast.error(tToasts('onlyDraftScheduledEditable'))
        }
      }
    }
    
    if (!postToLoad) {
      // Post not found in current workspace posts, try fetching from API
      if (!user?.uid) return
      
      user.getIdToken().then(token => {
        fetch(`/api/posts/${postIdFromUrl}?workspaceId=${workspaceId}&userId=${user.uid}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
        .then(async (response) => {
          if (!response.ok) {
            if (response.status === 404) {
              toast.error(tToasts('postNotFound'))
            } else {
              toast.error(tToasts('failedToLoadPost'))
            }
            return
          }
          
          // Check content type before parsing JSON
          const contentType = response.headers.get('content-type')
          if (!contentType || !contentType.includes('application/json')) {
            const text = await response.text()
            console.error('Expected JSON but got:', contentType, text.substring(0, 200))
            toast.error(tToasts('failedToLoadPost'))
            return
          }
          
          const data = await response.json()
          const post = data.post as ScheduledPost
          
          if (post && post.workspaceId === workspaceId) {
            loadPost(post)
          } else {
            toast.error(tToasts('postNotFound'))
          }
        })
        .catch(error => {
          console.error('Error fetching post:', error)
          toast.error(tToasts('failedToLoadPost'))
        })
      })
      return
    }

    loadPost(postToLoad)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, workspacePosts, workspaceId, user?.uid])

  const [isSaving, setIsSaving] = useState(false)
  const [draftId, setDraftId] = useState<string | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)

  // State for draft selector
  const [availableDrafts, setAvailableDrafts] = useState<ScheduledPost[]>([])
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false)
  const [showDraftSelection, setShowDraftSelection] = useState(false)
  
  // State for unsaved changes confirmation dialog
  const [pendingDraftToLoad, setPendingDraftToLoad] = useState<ScheduledPost | null>(null)
  const [showUnsavedChangesDialog, setShowUnsavedChangesDialog] = useState(false)
  const [isPendingReuse, setIsPendingReuse] = useState(false)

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
      
      console.log('Filtered drafts:', filteredDrafts.length, filteredDrafts)
      setAvailableDrafts(filteredDrafts)
    } catch (error) {
      console.error('Error loading drafts:', error)
      toast.error(tToasts('failedToLoadDrafts'))
    } finally {
      setIsLoadingDrafts(false)
    }
  }, [workspaceId, workspacePosts, tToasts])

  // Check if there's unsaved content
  const hasUnsavedContent = useCallback(() => {
    // Check if there's content or media that hasn't been saved as a draft
    const hasContent = content.trim().length > 0
    const hasMedia = mediaFiles.length > 0
    const hasUnsaved = (hasContent || hasMedia) && !draftId
    return hasUnsaved
  }, [content, mediaFiles, draftId])

  // Convert platform names/IDs to account IDs
  // Preserves all original target platforms - if platform name is found, includes ALL accounts for that platform
  const convertPlatformsToAccountIds = useCallback((platforms: ScheduledPost['platforms']): string[] => {
    if (!platforms || platforms.length === 0) return []
    
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    const accountIds: string[] = []
    const usedAccountIds = new Set<string>()
    
    for (const platformOrId of platforms) {
      // Check if it's already an account ID
      const accountById = socialAccounts.find(a => a.id === platformOrId && a.isActive)
      if (accountById && !usedAccountIds.has(accountById.id)) {
        accountIds.push(accountById.id)
        usedAccountIds.add(accountById.id)
        continue
      }
      
      // Otherwise, check if it's a platform name
      if (supportedPlatforms.includes(platformOrId)) {
        // Find ALL active accounts for this platform to preserve original target platforms
        const accountsForPlatform = socialAccounts.filter(a => 
          a.platform === platformOrId && a.isActive && !usedAccountIds.has(a.id)
        )
        accountsForPlatform.forEach(account => {
          accountIds.push(account.id)
          usedAccountIds.add(account.id)
        })
      }
    }
    
    return accountIds
  }, [socialAccounts])

  // Re-convert pending platforms when socialAccounts loads (handles race condition)
  useEffect(() => {
    if (pendingRawPlatformsRef.current && socialAccounts.length > 0) {
      const rawPlatforms = pendingRawPlatformsRef.current
      const accountIds = convertPlatformsToAccountIds(rawPlatforms)
      if (accountIds.length > 0) {
        console.log('Re-converted pending platforms after socialAccounts loaded:', accountIds)
        setSelectedPlatforms(accountIds)
        pendingRawPlatformsRef.current = null
      }
    }
  }, [socialAccounts, convertPlatformsToAccountIds])

  // Actually load the draft (internal function)
  const performLoadDraft = useCallback(async (draftPost: ScheduledPost) => {
    try {
      console.log('performLoadDraft called with post:', draftPost.id, 'platforms:', draftPost.platforms)
      
      // Check if localStorage has unsaved changes for this draft
      const persistedState = loadPersistedState()
      let hasUnsavedChanges = false
      if (persistedState && 
          persistedState.draftId === draftPost.id &&
          persistedState.timestamp &&
          draftPost.updatedAt) {
        // Handle both Date objects and Firestore Timestamps
        const draftUpdatedTime = draftPost.updatedAt instanceof Date 
          ? draftPost.updatedAt.getTime()
          : (draftPost.updatedAt && typeof draftPost.updatedAt === 'object' && 'toMillis' in draftPost.updatedAt)
          ? (draftPost.updatedAt as { toMillis: () => number }).toMillis()
          : new Date(draftPost.updatedAt as Date | string).getTime()
        hasUnsavedChanges = persistedState.timestamp > draftUpdatedTime
      }
      
      // If localStorage has newer content for this draft, use it instead
      if (hasUnsavedChanges && persistedState) {
        console.log('Found unsaved changes in localStorage, preserving them')
        setContent(persistedState.content || draftPost.content.text || '')
        
        // Restore media files from localStorage
        if (persistedState.mediaFiles && persistedState.mediaFiles.length > 0) {
          setMediaFiles(persistedState.mediaFiles.map((file: PersistedMediaFile) => ({
            file: new File([], file.fileName || 'media', { type: file.fileType }),
            preview: file.preview || file.firebaseUrl,
            type: file.type || 'image',
            firebaseUrl: file.firebaseUrl
          })))
        } else {
          setMediaFiles([])
        }
        
        setWorkspaceMediaUrls(persistedState.workspaceMediaUrls || [])
        setSelectedPlatforms(persistedState.selectedPlatforms || [])
        setPublishMode(persistedState.publishMode || 'now')
        setScheduledDate(persistedState.scheduledDate || '')
        setScheduledTime(persistedState.scheduledTime || '')
        setSelectedCampaign(persistedState.selectedCampaign || '')
        setPlatformTexts(persistedState.platformTexts || {})
        setActiveTab(persistedState.activeTab || 'base')
      } else {
        // Load from draft as normal
        setContent(draftPost.content.text || '')
        
        // Convert platforms to account IDs (handles both platform names and account IDs)
        const rawPlatforms = draftPost.platforms || []
        const accountIds = convertPlatformsToAccountIds(rawPlatforms)
        console.log('Converted platforms to account IDs:', accountIds)
        setSelectedPlatforms(accountIds)
        // Store raw platforms for re-conversion when socialAccounts loads (handles race condition)
        if (accountIds.length === 0 && rawPlatforms.length > 0) {
          pendingRawPlatformsRef.current = rawPlatforms
        } else {
          pendingRawPlatformsRef.current = null
        }
        
        setSelectedCampaign(draftPost.campaignId || '')
        
        // Load media URLs if they exist
        // All media URLs in saved drafts should be Firebase URLs (blob URLs should have been uploaded when draft was saved)
        if (draftPost.content?.mediaUrls && draftPost.content.mediaUrls.length > 0) {
          // Filter to only Firebase URLs (http/https) - ignore any blob URLs as they shouldn't exist in saved drafts
          const firebaseUrls = draftPost.content.mediaUrls.filter(url => 
            url.startsWith('http') || url.startsWith('https')
          )
          
          // All media URLs go to workspaceMediaUrls (single source of truth)
          // ComposeCanvas will sync these via draftPostForCanvas and handle them uniformly
          setWorkspaceMediaUrls(firebaseUrls)
          setMediaFiles([]) // No blob URLs in saved drafts
        } else {
          setMediaFiles([])
          setWorkspaceMediaUrls([])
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

        // Restore platform optimization state from draft
        if (draftPost.platformTexts && Object.keys(draftPost.platformTexts).length > 0) {
          setPlatformTexts(draftPost.platformTexts)
          // Set active tab to first platform key in the texts
          const firstPlatformKey = Object.keys(draftPost.platformTexts)[0]
          if (firstPlatformKey) {
            setActiveTab(firstPlatformKey)
          }
        } else {
          setPlatformTexts({})
          setActiveTab('base')
        }

        // Clear persisted state when loading a saved draft (only if not using localStorage content)
        clearPersistedState()
      }
      
      setDraftId(draftPost.id)
      setShowDraftSelection(false)
    } catch (error) {
      console.error('Error loading post:', error)
      toast.error(tToasts('failedToLoadPost'))
    }
  }, [setContent, setSelectedPlatforms, setSelectedCampaign, setDraftId, setMediaFiles, setScheduledDate, setScheduledTime, setPublishMode, setWorkspaceMediaUrls, clearPersistedState, convertPlatformsToAccountIds, loadPersistedState, tToasts])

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
      const token = await user.getIdToken()
      await fetch(`/api/workspace/${workspaceId}/media`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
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
  }, [user, workspaceId])

  // Load a specific draft (with unsaved changes check)
  const loadDraft = useCallback(async (draftPost: ScheduledPost) => {
    // Check if there's unsaved content
    if (hasUnsavedContent()) {
      // Show confirmation dialog
      setPendingDraftToLoad(draftPost)
      setShowUnsavedChangesDialog(true)
      return
    }
    
    // No unsaved content, proceed with loading
    await performLoadDraft(draftPost)
  }, [hasUnsavedContent, performLoadDraft])

  // Handle save and load
  const handleSaveAndLoadDraft = useCallback(async () => {
    if (!pendingDraftToLoad) return
    
    setIsSaving(true)
    try {
      // Save current content as draft first
      if (!user?.uid || !workspaceId) {
        toast.error(tToasts('mustBeLoggedInToSave'))
        setIsSaving(false)
        return
      }
      
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        try {
          finalMediaUrls = await uploadMediaFiles(mediaFiles)
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error(tToasts('failedToUploadMedia'))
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
        scheduledFor = new Date()
        scheduledFor.setMinutes(scheduledFor.getMinutes() + 1)
      }

      // Save account IDs directly to preserve original target platforms
      const platformsToSave = selectedPlatforms.length > 0 
        ? selectedPlatforms // Save account IDs directly to preserve original selections
        : [] // Empty array if no platforms selected

      // Save current content as draft
      await DatabaseService.saveDraftPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: finalMediaUrls
        },
        platforms: platformsToSave as ScheduledPost['platforms'], // Can be account IDs or platform names
        scheduledFor,
        campaignId: selectedCampaign || null,
        ...(isPlatformOptimized && Object.keys(platformTexts).length > 0 && {
          platformTexts,
          optimizePerPlatform: true
        })
      } as Partial<ScheduledPost>, draftId ? {
        updateDraftId: draftId
      } : {
        createNew: true
      })
      
      // Clear persisted state
      clearPersistedState()
      
      // Now load the requested draft
      await performLoadDraft(pendingDraftToLoad)
      
      // If reusing, clear draft ID so it saves as a new draft
      if (isPendingReuse) {
        setDraftId(null)
        setIsPendingReuse(false)
        // Remove the postId and reuse params from URL without reloading
        const newUrl = new URL(window.location.href)
        newUrl.searchParams.delete('postId')
        newUrl.searchParams.delete('reuse')
        window.history.replaceState({}, '', newUrl.toString())
      }
      
      setShowUnsavedChangesDialog(false)
      setPendingDraftToLoad(null)
      toast.success(tToasts('contentSavedAndDraftLoaded'))
    } catch (error) {
      console.error('Error saving draft:', error)
      toast.error(tToasts('failedToSaveDraft'))
    } finally {
      setIsSaving(false)
    }
  }, [pendingDraftToLoad, user?.uid, workspaceId, content, mediaFiles, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign, draftId, uploadMediaFiles, clearPersistedState, performLoadDraft, isPendingReuse, tToasts, isPlatformOptimized, platformTexts])

  // Handle discard and load
  const handleDiscardAndLoadDraft = useCallback(async () => {
    if (!pendingDraftToLoad) return
    
    // Clear persisted state
    clearPersistedState()
    
    // Load the draft
    await performLoadDraft(pendingDraftToLoad)
    
    // If reusing, clear draft ID so it saves as a new draft
    if (isPendingReuse) {
      setDraftId(null)
      setIsPendingReuse(false)
      // Remove the postId and reuse params from URL without reloading
      const newUrl = new URL(window.location.href)
      newUrl.searchParams.delete('postId')
      newUrl.searchParams.delete('reuse')
      window.history.replaceState({}, '', newUrl.toString())
    }
    
    setShowUnsavedChangesDialog(false)
    setPendingDraftToLoad(null)
  }, [pendingDraftToLoad, isPendingReuse, clearPersistedState, performLoadDraft])

  // Auto-save compose state to localStorage whenever it changes
  // Always save to localStorage to preserve AI changes and unsaved edits, even if there's a draftId
  useEffect(() => {
    // Debounce the save
    const timeoutId = setTimeout(() => {
      savePersistedState({
        composeMode,
        content,
        mediaFiles,
        workspaceMediaUrls,
        selectedPlatforms,
        publishMode,
        scheduledDate,
        scheduledTime,
        selectedCampaign,
        pinterestBoardIds,
        pinterestPinTitles,
        tiktokConfigs,
        instagramReelConfigs,
        instagramFacebookPostConfigs,
        youtubeConfigs,
        platformTexts,
        activeTab
      }, draftId)
    }, 500) // Save after 500ms of no changes

    return () => clearTimeout(timeoutId)
  }, [composeMode, content, mediaFiles, workspaceMediaUrls, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign, pinterestBoardIds, pinterestPinTitles, tiktokConfigs, instagramReelConfigs, instagramFacebookPostConfigs, youtubeConfigs, platformTexts, activeTab, draftId, savePersistedState])

  // Load drafts when component mounts or when draft IDs change (using string to avoid infinite loops)
  useEffect(() => {
    loadAvailableDrafts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, draftIdsString]) // Only depend on draftIdsString, not loadAvailableDrafts to avoid loops

  // Manual save draft function
  const handleSaveDraft = async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToSave'))
      return
    }
    
    // Don't save if there's no content
    if (!content.trim()) {
      toast.error(tToasts('pleaseEnterContent'))
      return
    }

    setIsSaving(true)
    
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      
      // Upload media files if any are attached
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          try {
            // Convert blob URLs to MediaFile objects for upload
            const blobFiles: MediaFile[] = await Promise.all(
              blobUrls.map(async (blobUrl) => {
                const response = await fetch(blobUrl)
                const blob = await response.blob()
                const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
                return {
                  file,
                  preview: blobUrl,
                  type: blob.type.startsWith('video/') ? 'video' : blob.type.startsWith('image/') ? 'image' : 'other',
                  firebaseUrl: undefined
                }
              })
            )
            
            const uploadedUrls = await uploadMediaFiles(blobFiles)
            finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
          } catch (error) {
            console.error('Error uploading media files:', error)
            toast.error(tToasts('failedToUploadMedia'))
            setIsSaving(false)
            return
          }
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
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

      // Save account IDs directly to preserve original target platforms
      // This maintains which specific accounts were selected, not just platform names
      // The platforms array can contain account IDs (for specific accounts) or platform names (for all accounts of that platform)
      const platformsToSave = selectedPlatforms.length > 0 
        ? selectedPlatforms // Save account IDs directly to preserve original selections
        : [] // Empty array if no platforms selected

      // Build platformMetadata for Pinterest board IDs, pin titles, TikTok settings, YouTube settings, and Instagram/Facebook settings
      const platformMetadata: Record<string, { boardId?: string; pinTitle?: string; privacyLevel?: string; allowComments?: boolean; postToGrid?: boolean; publishType?: 'timeline' | 'story'; privacyStatus?: string }> = {}
      selectedPlatforms.forEach(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        if (account?.platform.toLowerCase() === 'pinterest') {
          const metadata: { boardId?: string; pinTitle?: string } = {}
          if (pinterestBoardIds[accountId]) {
            metadata.boardId = pinterestBoardIds[accountId]
          }
          if (pinterestPinTitles[accountId]) {
            metadata.pinTitle = pinterestPinTitles[accountId]
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'tiktok') {
          const metadata: { privacyLevel?: string; allowComments?: boolean } = {}
          const tiktokConfig = tiktokConfigs[accountId]
          if (tiktokConfig?.privacyLevel) {
            metadata.privacyLevel = tiktokConfig.privacyLevel
          }
          if (tiktokConfig?.allowComments !== undefined) {
            metadata.allowComments = tiktokConfig.allowComments
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'youtube') {
          const metadata: { privacyStatus?: string } = {}
          const youtubeConfig = youtubeConfigs[accountId]
          if (youtubeConfig?.privacyStatus) {
            metadata.privacyStatus = youtubeConfig.privacyStatus
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'instagram') {
          const metadata: { postToGrid?: boolean; publishType?: 'timeline' | 'story' } = {}
          // Check for reel config (postToGrid)
          const instagramReelConfig = instagramReelConfigs[accountId]
          if (instagramReelConfig?.postToGrid !== undefined) {
            metadata.postToGrid = instagramReelConfig.postToGrid
          }
          // Check for post config (publishType)
          const instagramPostConfig = instagramFacebookPostConfigs[accountId]
          if (instagramPostConfig?.publishType) {
            metadata.publishType = instagramPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'facebook') {
          const metadata: { publishType?: 'timeline' | 'story' } = {}
          const facebookPostConfig = instagramFacebookPostConfigs[accountId]
          if (facebookPostConfig?.publishType) {
            metadata.publishType = facebookPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        }
      })

      // If we're working on an existing draft, update it. Otherwise, create a new one.
      const id = await DatabaseService.saveDraftPost(user.uid, workspaceId, {
        content: {
          text: content,
          mediaUrls: finalMediaUrls
        },
        platforms: platformsToSave as ScheduledPost['platforms'], // Can be account IDs or platform names
        scheduledFor,
        campaignId: selectedCampaign || null,
        ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
        ...(isPlatformOptimized && Object.keys(platformTexts).length > 0 && {
          platformTexts,
          optimizePerPlatform: true
        })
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
      
      // Clear all form state after successfully saving draft
      setContent('')
      setMediaFiles([])
      setWorkspaceMediaUrls([])
      setSelectedPlatforms([])
      setSelectedCampaign('')
      setPublishMode('now')
      setScheduledDate('')
      setScheduledTime('')
      setDraftId(null)
      setPlatformTexts({})
      setActiveTab('base')

      // Clear persisted state
      clearPersistedState()
      
      toast.success(tToasts('draftSavedSuccessfully'))
    } catch (error) {
      console.error('Error saving draft:', error)
      toast.error(tToasts('failedToSaveDraft'))
    } finally {
      setIsSaving(false)
    }
  }

  // Clear draft after successful post
  const handleSuccess = useCallback(async (isScheduled: boolean = false) => {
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
    
    // Clear persisted state after successful post
    clearPersistedState()
    
    // Clear all form state
    setContent('')
    setMediaFiles([])
    setWorkspaceMediaUrls([])
    setSelectedPlatforms([])
    setSelectedCampaign('')
    setPublishMode('now')
    setScheduledDate('')
    setScheduledTime('')
    setPlatformTexts({})
    setActiveTab('base')

    // Refresh posts to get latest data
    await refreshPosts()
    
    // Show success toast notification
    toast.success(isScheduled ? tToasts('postScheduledSuccessfully') : tToasts('postPublishedSuccessfully'))
  }, [draftId, clearPersistedState, refreshPosts, tToasts])


  // Clear selected platforms when switching modes if they're incompatible
  useEffect(() => {
    setSelectedPlatforms(prev => {
      const incompatiblePlatforms = prev.filter(platformId => {
        const account = socialAccounts.find(a => a.id === platformId)
        if (!account) return false
        
        if (composeMode === 'reels-shorts') {
          // In reels-shorts mode, only allow facebook, instagram, tiktok, youtube
          return !['facebook', 'instagram', 'tiktok', 'youtube'].includes(account.platform.toLowerCase())
        } else {
          // In posts mode, exclude tiktok and youtube
          return ['tiktok', 'youtube'].includes(account.platform.toLowerCase())
        }
      })
      
      if (incompatiblePlatforms.length > 0) {
        return prev.filter(id => !incompatiblePlatforms.includes(id))
      }
      return prev
    })
  }, [composeMode, socialAccounts]) // Only depend on composeMode and socialAccounts

  // Get workspace-specific posts for ComposeCanvas
  const workspacePostsForCanvas = scheduledPosts.filter(p => p.workspaceId === workspaceId)
  
  // Determine selected campaign ID for canvas
  const selectedCampaignId = selectedCampaign || undefined
  const selectedCampaignObj = workspaceCampaigns.find(c => c.id === selectedCampaign)

  // Create draft post for ComposeCanvas if we have content
  // NOTE: This hook must be called before any early returns to maintain hook order
  const draftPostForCanvas: ScheduledPost | null = React.useMemo(() => {
    // Always create a draft post for compose mode, even if empty, so user can start typing
    // Include blob URLs from mediaFiles (local uploads) and Firebase URLs from workspaceMediaUrls (workspace media)
    const blobUrls = mediaFiles
      .map(file => file.preview)
      .filter((url): url is string => !!url && url.startsWith('blob:'))

    // Combine blob URLs with workspace media Firebase URLs
    const previewMediaUrls = [...workspaceMediaUrls, ...blobUrls]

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
        mediaUrls: previewMediaUrls, // Include both HTTP and blob URLs
        hashtags: [],
        mentions: []
      },
      // Store account IDs directly in platforms array to preserve multiple accounts from same platform
      // We'll convert to platform names only when saving to database
      platforms: selectedPlatforms as unknown as ScheduledPost['platforms'], // Store account IDs, not platform names, to preserve multiple accounts
      scheduledFor,
      status: 'draft' as const,
      campaignId: selectedCampaign || null,
      platformStatus: {}
    }
  }, [content, mediaFiles, workspaceMediaUrls, selectedPlatforms, draftId, workspaceId, user?.uid, publishMode, scheduledDate, scheduledTime, selectedCampaign])

  // Handle draft update callback
  const handleDraftUpdate = React.useCallback(async (updates: Partial<ScheduledPost>) => {
    if (!user?.uid || !workspaceId) return


    // Track if content was updated (for auto-save)
    let contentUpdated = false
    let updatedContent = content

    // Update local state based on updates
    if (updates.content?.text !== undefined) {
      setContent(updates.content.text)
      updatedContent = updates.content.text
      contentUpdated = true
    }
    if (updates.platforms) {
      // Handle platforms - can be either account IDs or platform names
      // Account IDs are passed directly from compose-canvas to preserve multiple accounts from same platform
      const platformIds = updates.platforms.map(platformOrId => {
        // If it's already an account ID (exists in socialAccounts), use it directly
        const accountById = socialAccounts.find(a => a.id === platformOrId)
        if (accountById) return accountById.id
        
        // Otherwise, it might be a platform name from an old draft - find first account with that platform
        // Note: This loses distinction between multiple accounts from same platform, but handles legacy data
        const accountByPlatform = socialAccounts.find(a => a.platform === platformOrId)
        return accountByPlatform?.id || platformOrId
      })
      // Remove duplicates and filter to only valid account IDs
      const uniqueIds = Array.from(new Set(platformIds.filter(id => 
        socialAccounts.some(acc => acc.id === id)
      )))
      setSelectedPlatforms(uniqueIds)
    }
    if (updates.scheduledFor) {
      const date = new Date(updates.scheduledFor)
      setScheduledDate(date.toISOString().split('T')[0])
      const hours = date.getHours().toString().padStart(2, '0')
      const minutes = date.getMinutes().toString().padStart(2, '0')
      setScheduledTime(`${hours}:${minutes}`)
    }
    if (updates.content?.mediaUrls) {
      const mediaUrls = updates.content!.mediaUrls!
      contentUpdated = true
      
      // Separate blob URLs (temporary local uploads) from Firebase URLs (uploaded media)
      const blobUrls = mediaUrls.filter(url => url.startsWith('blob:'))
      const firebaseUrls = mediaUrls.filter(url => !url.startsWith('blob:') && (url.startsWith('http') || url.startsWith('https')))
      
      // All Firebase URLs go to workspaceMediaUrls (single source of truth)
      // ComposeCanvas manages these via keptMediaUrls and syncs them back
      setWorkspaceMediaUrls(firebaseUrls)
      
      // Only track blob URLs in mediaFiles temporarily (they should be uploaded immediately)
      // These are temporary local uploads that haven't been uploaded yet
      setMediaFiles((currentMediaFiles) => {
        const blobUrlsSet = new Set(blobUrls)
        
        // Track existing blob URLs to avoid duplicates
        const existingBlobPreviews = new Set(
          currentMediaFiles
            .filter(f => f.preview?.startsWith('blob:'))
            .map(f => f.preview!)
        )
        
        // Keep existing blob files
        const existingBlobFiles = currentMediaFiles.filter(f => f.preview && blobUrlsSet.has(f.preview))
        
        // Add new blob URLs (temporary local uploads only)
        const newBlobUrls = blobUrls.filter(url => !existingBlobPreviews.has(url))
        const newBlobFiles: MediaFile[] = newBlobUrls.map((url) => ({
          file: new File([], url.split('/').pop() || 'media'),
          preview: url,
          type: url.includes('video') ? 'video' : 'image',
          firebaseUrl: undefined
        }))
        
        // Keep only blob URLs (temporary), Firebase URLs are in workspaceMediaUrls
        return [...existingBlobFiles, ...newBlobFiles]
      })
    }

    // Auto-save to database if content was updated and there's a draftId
    // This ensures AI-applied changes are persisted when user navigates away
    if (contentUpdated && draftId) {
      try {
        // Use currentMediaUrls from draftPostForCanvas as the single source of truth
        const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
        
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        let finalMediaUrls: string[] = firebaseUrls
        
        // Upload blob URLs if any
        if (blobUrls.length > 0) {
          try {
            const blobFiles: MediaFile[] = await Promise.all(
              blobUrls.map(async (blobUrl) => {
                const response = await fetch(blobUrl)
                const blob = await response.blob()
                const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
                return {
                  file,
                  preview: blobUrl,
                  type: blob.type.startsWith('video/') ? 'video' : blob.type.startsWith('image/') ? 'image' : 'other',
                  firebaseUrl: undefined
                }
              })
            )
            
            const uploadedUrls = await uploadMediaFiles(blobFiles)
            finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
          } catch (error) {
            console.error('Error uploading media files during auto-save:', error)
            // Continue with Firebase URLs only
          }
        }

        // Save to database
        await DatabaseService.saveDraftPost(user.uid, workspaceId, {
          content: {
            text: updatedContent,
            mediaUrls: finalMediaUrls
          },
          platforms: selectedPlatforms as ScheduledPost['platforms'],
          scheduledFor: publishMode === 'schedule' && scheduledDate && scheduledTime
            ? (() => {
                const date = new Date(scheduledDate)
                const [hours, minutes] = scheduledTime.split(':')
                date.setHours(parseInt(hours), parseInt(minutes), 0, 0)
                return date
              })()
            : new Date(Date.now() + 60000), // Default: 1 minute from now
          campaignId: selectedCampaign || null,
          ...(isPlatformOptimized && Object.keys(platformTexts).length > 0 && {
            platformTexts,
            optimizePerPlatform: true
          })
        } as Partial<ScheduledPost>, {
          updateDraftId: draftId
        })

        // Refresh workspace posts to get latest data
        await refreshPosts()
      } catch (error) {
        console.error('Error auto-saving draft after AI update:', error)
        // Don't show error to user - silent fail, changes are still in local state
      }
    }
  }, [user?.uid, workspaceId, setContent, setSelectedPlatforms, setScheduledDate, setScheduledTime, socialAccounts, draftId, content, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign, uploadMediaFiles, draftPostForCanvas, refreshPosts, isPlatformOptimized, platformTexts])

  // Handle post now action
  const handlePostNow = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToPost'))
      return
    }

    // Validate that text is not empty (required for all platforms)
    if (!content.trim()) {
      toast.error(tToasts('postTextRequired'))
      return
    }

    // Use selectedPlatforms directly (contains account IDs) - save account IDs, not platform names
    if (!selectedPlatforms || selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    setIsPublishing(true)
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          // Convert blob URLs to MediaFile objects for upload
          const blobFiles: MediaFile[] = await Promise.all(
            blobUrls.map(async (blobUrl) => {
              const response = await fetch(blobUrl)
              const blob = await response.blob()
              const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
              return {
                file,
                preview: blobUrl,
                type: blob.type.startsWith('video/') ? 'video' : 'image'
              }
            })
          )
          const uploadedUrls = await uploadMediaFiles(blobFiles)
          finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
        }
      }
      
      console.log('Media collection for publish:', {
        currentMediaUrlsCount: currentMediaUrls.length,
        currentMediaUrls,
        finalMediaUrlsCount: finalMediaUrls.length,
        finalMediaUrls
      })

      // Create post to publish immediately
      const scheduledFor = new Date()

      // Log media URLs for debugging
      console.log('Creating post with media URLs:', {
        finalMediaUrlsCount: finalMediaUrls.length,
        finalMediaUrls: finalMediaUrls,
        currentMediaUrlsCount: currentMediaUrls.length
      })

      // Build platformMetadata for Pinterest board IDs, pin titles, TikTok settings, YouTube settings, and Instagram/Facebook settings
      const platformMetadata: Record<string, { boardId?: string; pinTitle?: string; privacyLevel?: string; allowComments?: boolean; postToGrid?: boolean; publishType?: 'timeline' | 'story'; privacyStatus?: string }> = {}
      selectedPlatforms.forEach(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        if (account?.platform.toLowerCase() === 'pinterest') {
          const metadata: { boardId?: string; pinTitle?: string } = {}
          if (pinterestBoardIds[accountId]) {
            metadata.boardId = pinterestBoardIds[accountId]
          }
          if (pinterestPinTitles[accountId]) {
            metadata.pinTitle = pinterestPinTitles[accountId]
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'tiktok') {
          const metadata: { privacyLevel?: string; allowComments?: boolean } = {}
          const tiktokConfig = tiktokConfigs[accountId]
          if (tiktokConfig?.privacyLevel) {
            metadata.privacyLevel = tiktokConfig.privacyLevel
          }
          if (tiktokConfig?.allowComments !== undefined) {
            metadata.allowComments = tiktokConfig.allowComments
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'youtube') {
          const metadata: { privacyStatus?: string } = {}
          const youtubeConfig = youtubeConfigs[accountId]
          if (youtubeConfig?.privacyStatus) {
            metadata.privacyStatus = youtubeConfig.privacyStatus
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'instagram') {
          const metadata: { postToGrid?: boolean; publishType?: 'timeline' | 'story' } = {}
          // Check for reel config (postToGrid)
          const instagramReelConfig = instagramReelConfigs[accountId]
          if (instagramReelConfig?.postToGrid !== undefined) {
            metadata.postToGrid = instagramReelConfig.postToGrid
          }
          // Check for post config (publishType)
          const instagramPostConfig = instagramFacebookPostConfigs[accountId]
          if (instagramPostConfig?.publishType) {
            metadata.publishType = instagramPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'facebook') {
          const metadata: { publishType?: 'timeline' | 'story' } = {}
          const facebookPostConfig = instagramFacebookPostConfigs[accountId]
          if (facebookPostConfig?.publishType) {
            metadata.publishType = facebookPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        }
      })

      // Call API endpoint to create post and Cloud Tasks
      // Pass account IDs directly, not platform names
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          campaignId: selectedCampaign || null,
          content: {
            text: isPlatformOptimized && Object.keys(platformTexts).length > 0
              ? ((() => {
                  const firstAccount = socialAccounts.find(a => a.id === selectedPlatforms[0])
                  const firstKey = firstAccount?.platform.toLowerCase()
                  return (firstKey && platformTexts[firstKey]) || content
                })())
              : content,
            ...(finalMediaUrls.length > 0 && { mediaUrls: finalMediaUrls })
          },
          platforms: selectedPlatforms, // Save account IDs, not platform names
          scheduledFor: scheduledFor.toISOString(),
          status: 'scheduled',
          publishNow: true, // Execute Cloud Task immediately
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          // Include platform-optimized texts if enabled
          // platformTexts is already keyed by platform name (lowercase)
          ...(isPlatformOptimized && Object.keys(platformTexts).length > 0 && {
            platformTexts
          })
        })
      })

      if (!response.ok) {
        try {
          const contentType = response.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errorData = await response.json()
            throw new Error(errorData.error || errorData.details || 'Failed to create post')
          } else {
            await response.text()
            throw new Error(`Failed to create post: ${response.status} ${response.statusText}`)
          }
        } catch (error) {
          if (error instanceof Error) throw error
          throw new Error('Failed to create post')
        }
      }

      const contentType = response.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        const text = await response.text()
        console.error('Expected JSON but got:', contentType, text.substring(0, 200))
        throw new Error('Invalid response format from server')
      }

      const result = await response.json()
      if (!result.success) {
        throw new Error(result.error || 'Failed to create post')
      }

      await handleSuccess(false)
    } catch (error) {
      console.error('Error posting:', error)
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      const platformNames = selectedPlatforms.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        return account?.platform || 'x'
      })
      console.error('Post error details:', { errorMessage, platformNames, content: content.substring(0, 50) })
      toast.error(tToasts('failedToPost', { error: errorMessage }))
    } finally {
      setIsPublishing(false)
    }
  }, [user, workspaceId, content, selectedPlatforms, selectedCampaign, uploadMediaFiles, handleSuccess, draftPostForCanvas, socialAccounts, tToasts, pinterestBoardIds, pinterestPinTitles, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, isPlatformOptimized, platformTexts])

  // Handle schedule action
  const handleSchedule = useCallback(async () => {
    if (!user?.uid || !workspaceId) {
      toast.error(tToasts('mustBeLoggedInToSchedule'))
      return
    }

    // Validate that text is not empty (required for all platforms)
    if (!content.trim()) {
      toast.error(tToasts('postTextRequired'))
      return
    }

    // Use selectedPlatforms directly (contains account IDs) - save account IDs, not platform names
    if (!selectedPlatforms || selectedPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    if (!scheduledDate || !scheduledTime) {
      toast.error(tToasts('selectDateAndTime'))
      return
    }

    setIsSaving(true)
    try {
      // Use currentMediaUrls from draftPostForCanvas as the single source of truth
      // This includes all media (workspace media + local uploads) synced from ComposeCanvas
      const currentMediaUrls = draftPostForCanvas?.content?.mediaUrls || []
      let finalMediaUrls: string[] = []
      
      if (currentMediaUrls.length > 0) {
        // Separate blob URLs (need uploading) from Firebase URLs (already uploaded)
        const blobUrls = currentMediaUrls.filter(url => url.startsWith('blob:'))
        const firebaseUrls = currentMediaUrls.filter(url => url.startsWith('http') || url.startsWith('https'))
        
        // Upload blob URLs if any (temporary local uploads that need to be uploaded)
        if (blobUrls.length > 0) {
          // Convert blob URLs to MediaFile objects for upload
          const blobFiles: MediaFile[] = await Promise.all(
            blobUrls.map(async (blobUrl) => {
              const response = await fetch(blobUrl)
              const blob = await response.blob()
              const file = new File([blob], `media-${Date.now()}.${blob.type.split('/')[1] || 'png'}`, { type: blob.type })
              return {
                file,
                preview: blobUrl,
                type: blob.type.startsWith('video/') ? 'video' : 'image'
              }
            })
          )
          const uploadedUrls = await uploadMediaFiles(blobFiles)
          finalMediaUrls = [...firebaseUrls, ...uploadedUrls]
        } else {
          // All URLs are already Firebase URLs (workspace media or previously uploaded)
          finalMediaUrls = firebaseUrls
        }
      }

      // Create scheduled post
      const scheduledFor = new Date(scheduledDate)
      const [hours, minutes] = scheduledTime.split(':')
      scheduledFor.setHours(parseInt(hours), parseInt(minutes), 0, 0)

      // Build platformMetadata for Pinterest board IDs, pin titles, TikTok settings, YouTube settings, and Instagram/Facebook settings
      const platformMetadata: Record<string, { boardId?: string; pinTitle?: string; privacyLevel?: string; allowComments?: boolean; postToGrid?: boolean; publishType?: 'timeline' | 'story'; privacyStatus?: string }> = {}
      selectedPlatforms.forEach(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        if (account?.platform.toLowerCase() === 'pinterest') {
          const metadata: { boardId?: string; pinTitle?: string } = {}
          if (pinterestBoardIds[accountId]) {
            metadata.boardId = pinterestBoardIds[accountId]
          }
          if (pinterestPinTitles[accountId]) {
            metadata.pinTitle = pinterestPinTitles[accountId]
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'tiktok') {
          const metadata: { privacyLevel?: string; allowComments?: boolean } = {}
          const tiktokConfig = tiktokConfigs[accountId]
          if (tiktokConfig?.privacyLevel) {
            metadata.privacyLevel = tiktokConfig.privacyLevel
          }
          if (tiktokConfig?.allowComments !== undefined) {
            metadata.allowComments = tiktokConfig.allowComments
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'youtube') {
          const metadata: { privacyStatus?: string } = {}
          const youtubeConfig = youtubeConfigs[accountId]
          if (youtubeConfig?.privacyStatus) {
            metadata.privacyStatus = youtubeConfig.privacyStatus
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'instagram') {
          const metadata: { postToGrid?: boolean; publishType?: 'timeline' | 'story' } = {}
          // Check for reel config (postToGrid)
          const instagramReelConfig = instagramReelConfigs[accountId]
          if (instagramReelConfig?.postToGrid !== undefined) {
            metadata.postToGrid = instagramReelConfig.postToGrid
          }
          // Check for post config (publishType)
          const instagramPostConfig = instagramFacebookPostConfigs[accountId]
          if (instagramPostConfig?.publishType) {
            metadata.publishType = instagramPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        } else if (account?.platform.toLowerCase() === 'facebook') {
          const metadata: { publishType?: 'timeline' | 'story' } = {}
          const facebookPostConfig = instagramFacebookPostConfigs[accountId]
          if (facebookPostConfig?.publishType) {
            metadata.publishType = facebookPostConfig.publishType
          }
          if (Object.keys(metadata).length > 0) {
            platformMetadata[accountId] = metadata
          }
        }
      })

      // Call API endpoint to create post and Cloud Tasks
      // Pass account IDs directly, not platform names
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          campaignId: selectedCampaign || null,
          content: {
            text: isPlatformOptimized && Object.keys(platformTexts).length > 0
              ? ((() => {
                  const firstAccount = socialAccounts.find(a => a.id === selectedPlatforms[0])
                  const firstKey = firstAccount?.platform.toLowerCase()
                  return (firstKey && platformTexts[firstKey]) || content
                })())
              : content,
            mediaUrls: finalMediaUrls
          },
          platforms: selectedPlatforms, // Save account IDs, not platform names
          scheduledFor: scheduledFor.toISOString(),
          status: 'scheduled',
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          // Include platform-optimized texts if enabled
          // platformTexts is already keyed by platform name (lowercase)
          ...(isPlatformOptimized && Object.keys(platformTexts).length > 0 && {
            platformTexts
          })
        })
      })

      if (!response.ok) {
        try {
          const contentType = response.headers.get('content-type')
          if (contentType && contentType.includes('application/json')) {
            const errorData = await response.json()

            // Check if this is a token validation error with specific accounts
            if (errorData.failedAccounts && Array.isArray(errorData.failedAccounts) && errorData.failedAccounts.length > 0) {
              const platformNames = errorData.failedAccounts
                .map((acc: { platform: string; accountName: string }) => 
                  `${acc.accountName} (${acc.platform.charAt(0).toUpperCase() + acc.platform.slice(1)})`
                )
                .join(', ')
              
              const errorWithPlatforms = new Error(`Please reconnect: ${platformNames}`)
              // Store the structured data for potential future use
              ;(errorWithPlatforms as Error & { failedAccounts?: unknown }).failedAccounts = errorData.failedAccounts
              throw errorWithPlatforms
            }
            
            throw new Error(errorData.error || errorData.details || 'Failed to schedule post')
          } else {
            await response.text()
            throw new Error(`Failed to schedule post: ${response.status} ${response.statusText}`)
          }
        } catch (error) {
          if (error instanceof Error) throw error
          throw new Error('Failed to schedule post')
        }
      }

      const contentType = response.headers.get('content-type')
      if (!contentType || !contentType.includes('application/json')) {
        const text = await response.text()
        console.error('Expected JSON but got:', contentType, text.substring(0, 200))
        throw new Error('Invalid response format from server')
      }

      const result = await response.json()
      if (!result.success) {
        throw new Error(result.error || 'Failed to schedule post')
      }

      await handleSuccess(true)
    } catch (error) {
      console.error('Error scheduling:', error)
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      const platformNames = selectedPlatforms.map(accountId => {
        const account = socialAccounts.find(a => a.id === accountId)
        return account?.platform || 'x'
      })
      console.error('Schedule error details:', { errorMessage, platformNames, scheduledDate, scheduledTime })
      toast.error(tToasts('failedToSchedulePost', { error: errorMessage }))
    } finally {
      setIsSaving(false)
    }
  }, [user, workspaceId, content, selectedPlatforms, selectedCampaign, scheduledDate, scheduledTime, uploadMediaFiles, handleSuccess, draftPostForCanvas, socialAccounts, tToasts, pinterestBoardIds, pinterestPinTitles, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, isPlatformOptimized, platformTexts])

  // Early return check must come AFTER all hooks are called
  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-palette-dark overflow-hidden">
      <div className="flex-1 min-w-0 overflow-hidden relative">
        <div className={`w-full h-full py-3 sm:py-4 md:py-6 lg:py-8 pl-4 sm:pl-6 md:pl-8 overflow-hidden transition-all duration-200 ${
          isSidebarCollapsed 
            ? 'ml-4 xl:ml-6 2xl:ml-8' 
            : 'ml-8 xl:ml-12 2xl:ml-16'
        }`}>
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
                await loadAvailableDrafts(true)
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
              composeMode={composeMode}
              onComposeModeChange={setComposeMode}
              pinterestBoardIds={pinterestBoardIds}
              onPinterestBoardChange={handlePinterestBoardChange}
              pinterestPinTitles={pinterestPinTitles}
              onPinterestPinTitleChange={handlePinterestPinTitleChange}
              tiktokConfigs={tiktokConfigs}
              onTiktokConfigChange={handleTiktokConfigChange}
              instagramReelConfigs={instagramReelConfigs}
              onInstagramReelConfigChange={handleInstagramReelConfigChange}
              instagramFacebookPostConfigs={instagramFacebookPostConfigs}
              onInstagramFacebookPostConfigChange={handleInstagramFacebookPostConfigChange}
              youtubeConfigs={youtubeConfigs}
              onYoutubeConfigChange={handleYoutubeConfigChange}
              // Platform optimization props
              platformTexts={platformTexts}
              onPlatformTextsChange={setPlatformTexts}
              activeTab={activeTab}
              onActiveTabChange={setActiveTab}
              onAddPlatformTab={handleAddPlatformTab}
              onRemovePlatformTab={handleRemovePlatformTab}
              isOptimizingPlatforms={isOptimizingPlatforms}
            />
        </div>
      </div>

      {/* Unsaved Changes Confirmation Dialog */}
      <AlertDialog open={showUnsavedChangesDialog} onOpenChange={setShowUnsavedChangesDialog}>
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border-2 border-palette-navy/20 dark:border-palette-cream/10 max-w-xl w-[calc(100%-2rem)] sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
              <Save className="h-5 w-5 text-palette-navy dark:text-palette-orange flex-shrink-0" />
              <span>{tUnsaved('title')}</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-palette-navy/70 dark:text-palette-cream/70 pt-2">
              {tUnsaved('description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 sm:gap-2 sm:justify-end">
            <AlertDialogCancel 
              disabled={isSaving}
              className="border-palette-navy/20 hover:bg-gray-50 w-full sm:w-auto order-3 sm:order-1"
              onClick={() => {
                setShowUnsavedChangesDialog(false)
                setPendingDraftToLoad(null)
              }}
            >
              {tUnsaved('cancel')}
            </AlertDialogCancel>
            <Button
              onClick={handleDiscardAndLoadDraft}
              disabled={isSaving}
              variant="outline"
              className="border-palette-navy/20 hover:bg-gray-50 w-full sm:w-auto order-2 whitespace-normal sm:whitespace-nowrap"
            >
              {tUnsaved('discardAndLoad')}
            </Button>
            <Button
              onClick={handleSaveAndLoadDraft}
              disabled={isSaving}
              className="bg-palette-navy text-white hover:bg-palette-navy/90 dark:bg-palette-orange w-full sm:w-auto order-1 sm:order-3 whitespace-normal sm:whitespace-nowrap"
            >
              {isSaving ? tUnsaved('saving') : tUnsaved('saveAndLoad')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* AI Content Generation Modal */}
      <AIContentModal
        open={showAIContentModal}
        onOpenChange={setShowAIContentModal}
        workspaceId={workspaceId}
        brandDna={brandDna}
        campaign={selectedCampaignObj}
        selectedPlatforms={selectedPlatforms.map(accountId => {
          const account = socialAccounts.find(a => a.id === accountId)
          return account?.platform.toLowerCase() || accountId
        })}
        onGenerateContent={handleAIGenerateContent}
        onGeneratePlatformContent={handleAIGeneratePlatformContent}
      />
    </div>
  )
}