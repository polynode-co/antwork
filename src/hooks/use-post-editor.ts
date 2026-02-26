'use client'

import { useState, useCallback, useRef, useEffect, Dispatch, SetStateAction } from 'react'
import { ScheduledPost, SocialAccount, BrandDNA } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { StorageService } from '@/services/storage-service'
import { ImageGenerationOptions } from '@/components/workspace/compose/ai-content-modal'
import { toast } from 'sonner'

// Platform-specific config types (matching compose-canvas props)
export type TiktokConfig = { privacyLevel?: string; allowComments?: boolean }
export type InstagramReelConfig = { postToGrid?: boolean }
export type InstagramFacebookPostConfig = { publishType?: 'timeline' | 'story' }
export type YoutubeConfig = { privacyStatus?: string }
export type XCommunityConfig = { communityId?: string; communityName?: string; shareWithFollowers?: boolean }

export interface UsePostEditorOptions {
  workspaceId: string
  userId: string | undefined
  socialAccounts: SocialAccount[]
  initialContent?: string
  initialPlatformTexts?: Record<string, string>
  initialActiveTab?: string
  initialPlatformConfigs?: {
    pinterestBoardIds?: Record<string, string>
    pinterestPinTitles?: Record<string, string>
    tiktokConfigs?: Record<string, TiktokConfig>
    instagramReelConfigs?: Record<string, InstagramReelConfig>
    instagramFacebookPostConfigs?: Record<string, InstagramFacebookPostConfig>
    youtubeConfigs?: Record<string, YoutubeConfig>
    xCommunityConfigs?: Record<string, XCommunityConfig>
  }
  /** Called when AI uploads an image — page decides where to put the URL */
  onAIImageUploaded?: (url: string) => void
}

export interface UsePostEditorReturn {
  // Content
  content: string
  setContent: (content: string) => void

  // Platform text optimization
  platformTexts: Record<string, string>
  setPlatformTexts: Dispatch<SetStateAction<Record<string, string>>>
  activeTab: string
  setActiveTab: (tab: string) => void
  isOptimizingPlatforms: boolean
  handleAddPlatformTab: (platformKey: string) => void
  handleRemovePlatformTab: (platformKey: string) => void

  // Platform-specific configs
  pinterestBoardIds: Record<string, string>
  handlePinterestBoardChange: (accountId: string, boardId: string) => void
  pinterestPinTitles: Record<string, string>
  handlePinterestPinTitleChange: (accountId: string, pinTitle: string) => void
  tiktokConfigs: Record<string, TiktokConfig>
  handleTiktokConfigChange: (accountId: string, config: TiktokConfig) => void
  instagramReelConfigs: Record<string, InstagramReelConfig>
  handleInstagramReelConfigChange: (accountId: string, config: InstagramReelConfig) => void
  instagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig>
  handleInstagramFacebookPostConfigChange: (accountId: string, config: InstagramFacebookPostConfig) => void
  youtubeConfigs: Record<string, YoutubeConfig>
  handleYoutubeConfigChange: (accountId: string, config: YoutubeConfig) => void
  xCommunityConfigs: Record<string, XCommunityConfig>
  handleXCommunityConfigChange: (accountId: string, config: XCommunityConfig) => void

  // AI content modal
  brandDna: BrandDNA | null
  showAIContentModal: boolean
  setShowAIContentModal: (show: boolean) => void
  handleAIGenerateContent: (content: string, imageOptions?: ImageGenerationOptions) => Promise<void>
  handleAIGeneratePlatformContent: (platformContents: Record<string, string>, imageOptions?: ImageGenerationOptions, selectedPlatforms?: string[]) => Promise<void>

  // Utilities
  buildPlatformMetadata: (selectedPlatforms: string[]) => Record<string, Record<string, unknown>>
  loadPlatformConfigsFromPost: (post: ScheduledPost) => void
  resetAllState: () => void
}

export function usePostEditor(options: UsePostEditorOptions): UsePostEditorReturn {
  const {
    workspaceId,
    userId,
    socialAccounts,
    initialContent = '',
    initialPlatformTexts = {},
    initialActiveTab = 'base',
    initialPlatformConfigs,
    onAIImageUploaded,
  } = options

  // ── Content ──────────────────────────────────────────────────────────
  const [content, setContent] = useState(initialContent)

  // ── Platform text optimization ───────────────────────────────────────
  const [platformTexts, setPlatformTexts] = useState<Record<string, string>>(initialPlatformTexts)
  const [activeTab, setActiveTab] = useState<string>(initialActiveTab)
  const [isOptimizingPlatforms] = useState(false)
  const removedPlatformTextsRef = useRef<Record<string, string>>({})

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

  const handleRemovePlatformTab = useCallback((platformKey: string) => {
    setPlatformTexts(prev => {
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

  // ── Platform-specific configs ────────────────────────────────────────
  const [pinterestBoardIds, setPinterestBoardIds] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestBoardIds || {}
  )
  const [pinterestPinTitles, setPinterestPinTitles] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestPinTitles || {}
  )
  const [tiktokConfigs, setTiktokConfigs] = useState<Record<string, TiktokConfig>>(
    initialPlatformConfigs?.tiktokConfigs || {}
  )
  const [instagramReelConfigs, setInstagramReelConfigs] = useState<Record<string, InstagramReelConfig>>(
    initialPlatformConfigs?.instagramReelConfigs || {}
  )
  const [instagramFacebookPostConfigs, setInstagramFacebookPostConfigs] = useState<Record<string, InstagramFacebookPostConfig>>(
    initialPlatformConfigs?.instagramFacebookPostConfigs || {}
  )
  const [youtubeConfigs, setYoutubeConfigs] = useState<Record<string, YoutubeConfig>>(
    initialPlatformConfigs?.youtubeConfigs || {}
  )
  const [xCommunityConfigs, setXCommunityConfigs] = useState<Record<string, XCommunityConfig>>(
    initialPlatformConfigs?.xCommunityConfigs || {}
  )

  const handlePinterestBoardChange = useCallback((accountId: string, boardId: string) => {
    setPinterestBoardIds(prev => ({ ...prev, [accountId]: boardId }))
  }, [])

  const handlePinterestPinTitleChange = useCallback((accountId: string, pinTitle: string) => {
    setPinterestPinTitles(prev => ({ ...prev, [accountId]: pinTitle }))
  }, [])

  const handleTiktokConfigChange = useCallback((accountId: string, config: TiktokConfig) => {
    setTiktokConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleInstagramReelConfigChange = useCallback((accountId: string, config: InstagramReelConfig) => {
    setInstagramReelConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleInstagramFacebookPostConfigChange = useCallback((accountId: string, config: InstagramFacebookPostConfig) => {
    setInstagramFacebookPostConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleYoutubeConfigChange = useCallback((accountId: string, config: YoutubeConfig) => {
    setYoutubeConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleXCommunityConfigChange = useCallback((accountId: string, config: XCommunityConfig) => {
    setXCommunityConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  // ── Brand DNA ────────────────────────────────────────────────────────
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)

  useEffect(() => {
    const fetchBrandDna = async () => {
      if (!workspaceId) return
      try {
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

  // ── AI Content Modal ─────────────────────────────────────────────────
  const [showAIContentModal, setShowAIContentModal] = useState(false)

  // Helper: upload AI-generated image to Firebase
  const uploadAIImage = useCallback(async (base64Data: string, mimeType: string): Promise<string | null> => {
    if (!userId) throw new Error('Not authenticated')

    const byteCharacters = atob(base64Data)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const byteArray = new Uint8Array(byteNumbers)
    const blob = new Blob([byteArray], { type: mimeType })
    const extension = mimeType.split('/')[1] || 'png'
    const file = new File([blob], `ai-generated-${Date.now()}.${extension}`, { type: mimeType })

    const firebaseUrl = await StorageService.uploadWorkspaceMedia(workspaceId, file)

    // Save metadata to Firestore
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
        userId,
        tags: ['ai-generated', 'compose']
      })
    })

    return firebaseUrl
  }, [userId, workspaceId])

  const handleAIGenerateContent = useCallback(async (generatedContent: string, imageOptions?: ImageGenerationOptions) => {
    setContent(generatedContent)

    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage
        toast.info('Uploading image...')
        const firebaseUrl = await uploadAIImage(base64Data, mimeType)
        if (firebaseUrl) {
          onAIImageUploaded?.(firebaseUrl)
        }
        toast.success('Content and image generated')
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success('Content optimized successfully')
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success('Content optimized successfully')
    }
  }, [uploadAIImage, onAIImageUploaded])

  const handleAIGeneratePlatformContent = useCallback(async (
    generatedPlatformTexts: Record<string, string>,
    imageOptions?: ImageGenerationOptions,
    selectedPlatforms?: string[]
  ) => {
    // If selectedPlatforms provided, filter to matching platform keys
    if (selectedPlatforms && selectedPlatforms.length > 0) {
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
      setPlatformTexts(newPlatformTexts)
      const firstPlatformKey = Object.keys(newPlatformTexts)[0]
      if (firstPlatformKey) {
        setActiveTab(firstPlatformKey)
      }
      // Set base content to first platform's content if empty
      if (!content.trim() && Object.values(newPlatformTexts).length > 0) {
        setContent(Object.values(newPlatformTexts)[0])
      }
    } else {
      // Edit page style: set base content + platform-specific texts
      if (generatedPlatformTexts['base']) {
        setContent(generatedPlatformTexts['base'])
      }
      const platformTextsUpdate: Record<string, string> = {}
      Object.entries(generatedPlatformTexts).forEach(([key, value]) => {
        if (key !== 'base') {
          platformTextsUpdate[key] = value
        }
      })
      if (Object.keys(platformTextsUpdate).length > 0) {
        setPlatformTexts(prev => ({ ...prev, ...platformTextsUpdate }))
      }
    }

    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage
        toast.info('Uploading image...')
        const firebaseUrl = await uploadAIImage(base64Data, mimeType)
        if (firebaseUrl) {
          onAIImageUploaded?.(firebaseUrl)
        }
        toast.success('Platform-optimized content and image generated')
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success('Platform-optimized content generated')
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success('Content optimized for each platform')
    }
  }, [socialAccounts, content, uploadAIImage, onAIImageUploaded])

  // ── buildPlatformMetadata ────────────────────────────────────────────
  const buildPlatformMetadata = useCallback((selectedPlatforms: string[]): Record<string, Record<string, unknown>> => {
    const platformMetadata: Record<string, Record<string, unknown>> = {}
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      if (!account) return
      const platform = account.platform.toLowerCase()
      const metadata: Record<string, unknown> = {}

      if (platform === 'pinterest') {
        if (pinterestBoardIds[accountId]) metadata.boardId = pinterestBoardIds[accountId]
        if (pinterestPinTitles[accountId]) metadata.pinTitle = pinterestPinTitles[accountId]
      } else if (platform === 'tiktok') {
        const config = tiktokConfigs[accountId]
        if (config?.privacyLevel) metadata.privacyLevel = config.privacyLevel
        if (config?.allowComments !== undefined) metadata.allowComments = config.allowComments
      } else if (platform === 'youtube') {
        const config = youtubeConfigs[accountId]
        if (config?.privacyStatus) metadata.privacyStatus = config.privacyStatus
      } else if (platform === 'instagram') {
        const reelConfig = instagramReelConfigs[accountId]
        if (reelConfig?.postToGrid !== undefined) metadata.postToGrid = reelConfig.postToGrid
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
      } else if (platform === 'facebook') {
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
      } else if (platform === 'x') {
        const config = xCommunityConfigs[accountId]
        if (config?.communityId) {
          metadata.communityId = config.communityId
          metadata.communityName = config.communityName
          if (config.shareWithFollowers) metadata.shareWithFollowers = config.shareWithFollowers
        }
      }

      if (Object.keys(metadata).length > 0) {
        platformMetadata[accountId] = metadata
      }
    })
    return platformMetadata
  }, [socialAccounts, pinterestBoardIds, pinterestPinTitles, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, xCommunityConfigs])

  // ── loadPlatformConfigsFromPost ──────────────────────────────────────
  const loadPlatformConfigsFromPost = useCallback((post: ScheduledPost) => {
    if (post.platformMetadata) {
      const newPinterestBoardIds: Record<string, string> = {}
      const newPinterestPinTitles: Record<string, string> = {}
      const newTiktokConfigs: Record<string, TiktokConfig> = {}
      const newInstagramReelConfigs: Record<string, InstagramReelConfig> = {}
      const newInstagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig> = {}
      const newYoutubeConfigs: Record<string, YoutubeConfig> = {}
      const newXCommunityConfigs: Record<string, XCommunityConfig> = {}

      Object.entries(post.platformMetadata).forEach(([accountId, meta]) => {
        const m = meta as Record<string, unknown>
        if (m.boardId) newPinterestBoardIds[accountId] = m.boardId as string
        if (m.pinTitle) newPinterestPinTitles[accountId] = m.pinTitle as string
        if (m.privacyLevel !== undefined || m.allowComments !== undefined) {
          const account = socialAccounts.find(a => a.id === accountId)
          if (account?.platform === 'tiktok') {
            newTiktokConfigs[accountId] = { privacyLevel: m.privacyLevel as string, allowComments: m.allowComments as boolean }
          }
        }
        if (m.postToGrid !== undefined) newInstagramReelConfigs[accountId] = { postToGrid: m.postToGrid as boolean }
        if (m.publishType !== undefined) newInstagramFacebookPostConfigs[accountId] = { publishType: m.publishType as 'timeline' | 'story' }
        if (m.privacyStatus !== undefined) newYoutubeConfigs[accountId] = { privacyStatus: m.privacyStatus as string }
        if (m.communityId !== undefined) {
          const account = socialAccounts.find(a => a.id === accountId)
          if (account?.platform === 'x') {
            newXCommunityConfigs[accountId] = {
              communityId: m.communityId as string,
              communityName: m.communityName as string | undefined,
              shareWithFollowers: m.shareWithFollowers as boolean | undefined,
            }
          }
        }
      })

      setPinterestBoardIds(newPinterestBoardIds)
      setPinterestPinTitles(newPinterestPinTitles)
      setTiktokConfigs(newTiktokConfigs)
      setInstagramReelConfigs(newInstagramReelConfigs)
      setInstagramFacebookPostConfigs(newInstagramFacebookPostConfigs)
      setYoutubeConfigs(newYoutubeConfigs)
      setXCommunityConfigs(newXCommunityConfigs)
    } else {
      setPinterestBoardIds({})
      setPinterestPinTitles({})
      setTiktokConfigs({})
      setInstagramReelConfigs({})
      setInstagramFacebookPostConfigs({})
      setYoutubeConfigs({})
      setXCommunityConfigs({})
    }
  }, [socialAccounts])

  // ── resetAllState ────────────────────────────────────────────────────
  const resetAllState = useCallback(() => {
    setContent('')
    setPlatformTexts({})
    setActiveTab('base')
    setPinterestBoardIds({})
    setPinterestPinTitles({})
    setTiktokConfigs({})
    setInstagramReelConfigs({})
    setInstagramFacebookPostConfigs({})
    setYoutubeConfigs({})
    setXCommunityConfigs({})
    removedPlatformTextsRef.current = {}
  }, [])

  return {
    // Content
    content,
    setContent,

    // Platform text optimization
    platformTexts,
    setPlatformTexts,
    activeTab,
    setActiveTab,
    isOptimizingPlatforms,
    handleAddPlatformTab,
    handleRemovePlatformTab,

    // Platform-specific configs
    pinterestBoardIds,
    handlePinterestBoardChange,
    pinterestPinTitles,
    handlePinterestPinTitleChange,
    tiktokConfigs,
    handleTiktokConfigChange,
    instagramReelConfigs,
    handleInstagramReelConfigChange,
    instagramFacebookPostConfigs,
    handleInstagramFacebookPostConfigChange,
    youtubeConfigs,
    handleYoutubeConfigChange,
    xCommunityConfigs,
    handleXCommunityConfigChange,

    // AI content modal
    brandDna,
    showAIContentModal,
    setShowAIContentModal,
    handleAIGenerateContent,
    handleAIGeneratePlatformContent,

    // Utilities
    buildPlatformMetadata,
    loadPlatformConfigsFromPost,
    resetAllState,
  }
}
