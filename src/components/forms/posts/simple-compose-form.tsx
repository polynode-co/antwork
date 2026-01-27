"use client"

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { Campaign, BrandDNA, ScheduledPost, SocialAccount } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { StorageService } from '@/services/storage-service'
import { DatabaseService } from '@/services/database-service'
import { MediaFile } from '@/components/ui/media-upload'
import Image from 'next/image'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { MediaSelectionDialog } from '@/components/forms/posts/media-selection-dialog'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { 
  Sparkles, 
  Image as ImageIcon,
  Smile,
  Loader2,
  Plus,
  Calendar,
  Save,
  File as FileIcon,
  Upload,
  ChevronUp,
  ChevronDown,
  ArrowLeft
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import { PostsTableView } from '@/components/posts/tables/posts-table-view'
import { 
  PostPlatformRow,
  getPostPlatformAccounts,
  getPostOverallStatus
} from '@/components/posts/shared/table-utils'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Input } from '@/components/ui/input'
import { PlatformSelector } from '@/components/forms/shared/platform-selector'
import { Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  getPlatformSpecs,
  getRequiredMediaTypes,
} from '@/lib/platforms/client'

interface SimpleComposeFormProps {
  campaigns: Campaign[]
  onSuccess?: () => void
  content: string
  setContent: (content: string) => void
  mediaFiles: MediaFile[]
  setMediaFiles: (files: MediaFile[]) => void
  selectedPlatforms: string[]
  setSelectedPlatforms: (platforms: string[]) => void
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  setScheduledDate: (date: string) => void
  scheduledTime: string
  setScheduledTime: (time: string) => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  selectedCampaign?: string
  setSelectedCampaign?: (campaignId: string) => void
  onPublishReady?: (publishFn: () => void, isPublishing: boolean, canPublish: boolean) => void
  hidePublishButton?: boolean
  onPublish?: () => void
  isPublishing?: boolean
  canPublish?: boolean
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  socialAccounts?: SocialAccount[]
  formWidth?: 'half' | 'full' | 'collapsed'
  draftId?: string | null
  onDeleteDraft?: () => void
  onResetDraftId?: () => void
  availableDrafts?: ScheduledPost[]
  isLoadingDrafts?: boolean
  onLoadDraft?: (draft: ScheduledPost) => void
  onShowDraftSelection?: () => void
  onHideDraftSelection?: () => void
  showDraftSelection?: boolean
}

export function SimpleComposeForm({ 
  campaigns, 
  onSuccess,
  content,
  setContent,
  mediaFiles,
  setMediaFiles,
  selectedPlatforms,
  setSelectedPlatforms,
  publishMode,
  scheduledDate,
  setScheduledDate,
  scheduledTime,
  setScheduledTime,
  onSaveDraft,
  isSavingDraft = false,
  selectedCampaign: externalSelectedCampaign,
  setSelectedCampaign: externalSetSelectedCampaign,
  onPublishReady,
  hidePublishButton = false,
  onPublish,
  isPublishing = false,
  canPublish = true,
  onPublishModeChange,
  socialAccounts = [],
  draftId,
  onDeleteDraft,
  onResetDraftId,
  availableDrafts = [],
  isLoadingDrafts = false,
  onLoadDraft,
  onShowDraftSelection,
  onHideDraftSelection,
  showDraftSelection = false,
}: SimpleComposeFormProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const t = useTranslations('compose.editor.postContent')
  const tToasts = useTranslations('toasts.common')
  
  // State for draft selection sorting
  const [draftSortBy, setDraftSortBy] = useState<'date' | 'status' | 'platform' | 'created'>('date')
  const [draftSortOrder, setDraftSortOrder] = useState<'asc' | 'desc'>('desc')
  
  // Mobile preview state
  const [mobilePreviewPost, setMobilePreviewPost] = useState<ScheduledPost | null>(null)
  const [mobilePreviewPlatform, setMobilePreviewPlatform] = useState<string | null>(null)
  const [mobilePreviewAccount, setMobilePreviewAccount] = useState<SocialAccount | null>(null)
  const [mobilePreviewPlatformAccounts, setMobilePreviewPlatformAccounts] = useState<Array<{ platform: string; account: SocialAccount | null }> | null>(null)
  
  // Form state
  const [isGenerating, setIsGenerating] = useState(false)
  const [isGeneratingText, setIsGeneratingText] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  // Track which image index is being refined (for skeleton overlay)
  const [refiningImageIndex, setRefiningImageIndex] = useState<number | null>(null)
  
  const [internalSelectedCampaign, setInternalSelectedCampaign] = useState('')
  
  // Use external campaign if provided, otherwise use internal state
  const selectedCampaign = externalSelectedCampaign !== undefined ? externalSelectedCampaign : internalSelectedCampaign
  const setSelectedCampaign = externalSetSelectedCampaign || setInternalSelectedCampaign
  
  // Use refs for latest values to avoid re-creating handleSubmit
  const contentRef = useRef(content)
  const selectedPlatformsRef = useRef(selectedPlatforms)
  const publishModeRef = useRef(publishMode)
  const scheduledDateRef = useRef(scheduledDate)
  const scheduledTimeRef = useRef(scheduledTime)
  const selectedCampaignRef = useRef(selectedCampaign)
  
  // Refs for textarea resizing
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const textareaContainerRef = useRef<HTMLDivElement>(null)
  
  // Keep refs in sync
  useEffect(() => {
    contentRef.current = content
    selectedPlatformsRef.current = selectedPlatforms
    publishModeRef.current = publishMode
    scheduledDateRef.current = scheduledDate
    scheduledTimeRef.current = scheduledTime
    selectedCampaignRef.current = selectedCampaign
  }, [content, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign])

  // Auto-deselect platforms when content is removed or required media is removed
  useEffect(() => {
    if (selectedPlatforms.length === 0 || socialAccounts.length === 0) return

    const isContentEmpty = !content.trim()

    // If content is empty, deselect all platforms
    if (isContentEmpty) {
      if (selectedPlatforms.length > 0) {
        setSelectedPlatforms([])
        toast.warning('All platforms deselected. Please write some content first.')
      }
      return
    }

    // Check media types using platform specs
    const hasVideoFiles = mediaFiles.some(file => file.type === 'video')
    const hasImageFiles = mediaFiles.some(file => file.type === 'image')

    // Find platforms that should be deselected based on required media
    const platformsToDeselect: string[] = []
    
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (!account) return

      const platform = account.platform.toLowerCase()
      const requiredTypes = getRequiredMediaTypes(platform)
      
      if (requiredTypes.length > 0) {
        const hasRequiredMedia = requiredTypes.some(type => {
          if (type === 'video') return hasVideoFiles
          if (type === 'image') return hasImageFiles
          return false
        })
        
        if (!hasRequiredMedia) {
          platformsToDeselect.push(accountId)
        }
      }
    })

    // Deselect platforms that no longer have required media
    if (platformsToDeselect.length > 0) {
      const remainingPlatforms = selectedPlatforms.filter(id => !platformsToDeselect.includes(id))
      if (remainingPlatforms.length !== selectedPlatforms.length) {
        setSelectedPlatforms(remainingPlatforms)
        const platformNames = platformsToDeselect.map(id => {
          const account = socialAccounts.find(acc => acc.id === id)
          return account?.platform || 'platform'
        }).join(', ')
        toast.warning(`Removed ${platformNames} from selection. Required media is missing.`)
      }
    }
  }, [content, mediaFiles, selectedPlatforms, socialAccounts, setSelectedPlatforms])
  
  // Unified AI prompt state (for both generation and refinement)
  const [aiPrompt, setAiPrompt] = useState('')
  const [generateImage, setGenerateImage] = useState(false)
  const [isGeneratingImage, setIsGeneratingImage] = useState(false)
  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const [accountsExpanded, setAccountsExpanded] = useState(true)
  
  // Refinement mode: 'text' | 'image' | 'both'
  const [refinementMode, setRefinementMode] = useState<'text' | 'image' | 'both'>('text')
  
  // Track last saved state to detect changes
  const [lastSavedState, setLastSavedState] = useState<{
    content: string
    mediaFilesCount: number
    selectedPlatforms: string[]
  } | null>(null)
  
  // Track if draft was explicitly saved (user clicked "Save Draft")
  const [isExplicitlySaved, setIsExplicitlySaved] = useState(false)
  
  // Initialize last saved state when content is first loaded (handles draft loading)
  // If draftId exists, it means a draft was loaded, so mark it as explicitly saved
  useEffect(() => {
    if (draftId && !isExplicitlySaved) {
      setIsExplicitlySaved(true)
    }
  }, [draftId, isExplicitlySaved])
  
  useEffect(() => {
    if (lastSavedState === null && (content.trim() || mediaFiles.length > 0)) {
      setLastSavedState({
        content: content,
        mediaFilesCount: mediaFiles.length,
        selectedPlatforms: [...selectedPlatforms],
      })
    }
  }, [content, mediaFiles.length, selectedPlatforms, lastSavedState])
  
  
  // Clear all content and media
  const performClearContent = useCallback((showToast = true) => {
    setContent('')
    // Revoke blob URLs to free memory
    mediaFiles.forEach(file => {
      if (file.preview?.startsWith('blob:')) {
        URL.revokeObjectURL(file.preview)
      }
    })
    setMediaFiles([])
    
    // Reset refinement mode
    setRefinementMode('text')
    
    // Only delete draft if it wasn't explicitly saved
    // Explicitly saved drafts should remain in the database but mark as cleared
    if (draftId) {
      if (!isExplicitlySaved && onDeleteDraft) {
        // Delete draft if it wasn't explicitly saved
        onDeleteDraft()
      } else if (isExplicitlySaved) {
        // Mark explicitly saved draft as cleared in sessionStorage to prevent reload
        // Use a key that includes workspaceId if available, otherwise just use draftId
        try {
          const clearedDrafts = JSON.parse(sessionStorage.getItem('clearedDrafts') || '[]')
          if (!clearedDrafts.includes(draftId)) {
            clearedDrafts.push(draftId)
            sessionStorage.setItem('clearedDrafts', JSON.stringify(clearedDrafts))
          }
        } catch (error) {
          console.error('Error storing cleared draft:', error)
        }
        // Reset draftId so new content creates a new draft
        onResetDraftId?.()
      } else {
        // If draft wasn't explicitly saved but exists, reset draftId after clearing
        onResetDraftId?.()
      }
    }
    
    if (showToast) {
      toast.success(tToasts('contentCleared'))
    }
    // Reset saved state since we cleared everything
    setLastSavedState(null)
    setIsExplicitlySaved(false)
  }, [mediaFiles, setContent, setMediaFiles, draftId, onDeleteDraft, onResetDraftId, isExplicitlySaved, tToasts])
  
  // Media preview dialog state
  const [previewDialogOpen, setPreviewDialogOpen] = useState(false)
  const [previewIndex, setPreviewIndex] = useState(0)
  
  // Media selection dialog state
  const [mediaSelectionDialogOpen, setMediaSelectionDialogOpen] = useState(false)

  // Helper function to process base64 image data
  const processBase64Image = (base64Data: string, mimeType: string): MediaFile => {
    // Clean base64 string (remove data URL prefix if present and trim whitespace)
    let cleanedBase64 = base64Data.trim()
    if (cleanedBase64.includes(',')) {
      cleanedBase64 = cleanedBase64.split(',')[1].trim()
    }
    
    // Validate base64 string
    if (!cleanedBase64 || cleanedBase64.length === 0) {
      throw new Error('Empty base64 data')
    }
    
    // Convert base64 to blob
    const byteCharacters = atob(cleanedBase64)
    const byteNumbers = new Array(byteCharacters.length)
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i)
    }
    const byteArray = new Uint8Array(byteNumbers)
    const blob = new Blob([byteArray], { type: mimeType || 'image/png' })
    
    // Validate blob
    if (blob.size === 0) {
      throw new Error('Generated blob is empty')
    }
    
    // Create a File object
    const fileName = `ai-generated-${Date.now()}.png`
    const file = new File([blob], fileName, { type: mimeType || 'image/png' })
    
    // Create preview URL
    const preview = URL.createObjectURL(blob)
    
    return {
      file,
      preview,
      type: 'image',
    }
  }

  // Helper function to convert image URL or File to base64
  const imageToBase64 = async (mediaFile: MediaFile): Promise<string> => {
    try {
      console.log('🔄 Converting image to base64', {
        hasFile: !!mediaFile.file,
        fileType: mediaFile.file?.type,
        fileSize: mediaFile.file?.size,
        preview: mediaFile.preview?.substring(0, 50),
        firebaseUrl: mediaFile.firebaseUrl?.substring(0, 50),
        previewType: mediaFile.preview?.startsWith('blob:') ? 'blob' : mediaFile.preview?.startsWith('http') ? 'http' : 'other',
      })
      
      // If we have the File object directly, use it (most reliable)
      if (mediaFile.file && mediaFile.file instanceof File && mediaFile.file.size > 0) {
        console.log('📁 Using File object directly', { size: mediaFile.file.size, type: mediaFile.file.type })
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            if (!reader.result || typeof reader.result !== 'string') {
              reject(new Error('FileReader returned invalid result'))
              return
            }
            const base64String = reader.result
            // Remove data URL prefix
            const base64 = base64String.includes(',') ? base64String.split(',')[1] : base64String
            if (!base64 || base64.length === 0) {
              reject(new Error('Empty base64 string after processing'))
              return
            }
            console.log('✅ File converted to base64', { length: base64.length })
            resolve(base64)
          }
          reader.onerror = (error) => {
            console.error('❌ FileReader error:', error)
            reject(new Error(`FileReader error: ${error}`))
          }
          reader.readAsDataURL(mediaFile.file!)
        })
      }
      
      // Fallback: convert from URL (prefer firebaseUrl if available, then preview)
      const url = mediaFile.firebaseUrl || mediaFile.preview
      if (!url) {
        throw new Error('No image URL or file available')
      }
      
      console.log('🌐 Converting from URL:', url.substring(0, 100))
      
      // Helper function to convert blob to base64
      const blobToBase64 = (blob: Blob): Promise<string> => {
        return new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onloadend = () => {
            if (!reader.result || typeof reader.result !== 'string') {
              reject(new Error('FileReader returned invalid result'))
              return
            }
            const base64String = reader.result
            // Remove data URL prefix
            const base64 = base64String.includes(',') ? base64String.split(',')[1] : base64String
            if (!base64 || base64.length === 0) {
              reject(new Error('Empty base64 string after processing'))
              return
            }
            resolve(base64)
          }
          reader.onerror = (error) => {
            console.error('❌ FileReader error:', error)
            reject(new Error(`FileReader error: ${error}`))
          }
          reader.readAsDataURL(blob)
        })
      }
      
      // If it's a blob URL, fetch it directly
      if (url.startsWith('blob:')) {
        console.log('📦 Fetching blob URL')
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Failed to fetch blob URL: ${response.statusText}`)
        }
        const blob = await response.blob()
        const base64 = await blobToBase64(blob)
        console.log('✅ Blob converted to base64', { length: base64.length })
        return base64
      }
      
      // If it's a Firebase Storage URL, use proxy endpoint
      if (url.includes('firebasestorage.googleapis.com')) {
        console.log('🔥 Fetching Firebase Storage URL via proxy')
        const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`
        const response = await fetch(proxyUrl)
        if (!response.ok) {
          throw new Error(`Failed to fetch image via proxy: ${response.statusText}`)
        }
        const blob = await response.blob()
        const base64 = await blobToBase64(blob)
        console.log('✅ Firebase image converted to base64', { length: base64.length })
        return base64
      }
      
      // If it's another HTTP URL, fetch it directly
      if (url.startsWith('http')) {
        console.log('🌍 Fetching HTTP URL')
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(`Failed to fetch image: ${response.statusText}`)
        }
        const blob = await response.blob()
        const base64 = await blobToBase64(blob)
        console.log('✅ HTTP image converted to base64', { length: base64.length })
        return base64
      }
      
      throw new Error(`Unsupported URL format: ${url.substring(0, 50)}`)
    } catch (error) {
      console.error('❌ Error converting image to base64:', error)
      throw error
    }
  }

  // Generate image from existing post content
  const generateImageFromContent = async () => {
    if (!currentWorkspace || !brandDna?.brandIdentity?.brandName) {
      toast.error(tToasts('brandDnaNotLoaded'))
      return
    }

    if (!content.trim()) {
      toast.error(tToasts('enterContentFirst'))
      return
    }

    setIsGeneratingImage(true)
    try {
      const token = await user?.getIdToken()
      const response = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          brandName: brandDna.brandIdentity.brandName,
          postText: content,
        })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || errorData.details || 'Failed to generate image')
      }

      const result = await response.json()
      
      if (result.success && result.image?.base64Data) {
        try {
          const newMediaFile = processBase64Image(result.image.base64Data, result.image.mimeType || 'image/png')
          setMediaFiles([...mediaFiles, newMediaFile])
        } catch (imageError) {
          console.error('Error processing generated image:', imageError)
          toast.error(`Failed to process generated image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
        }
      } else {
        throw new Error('No image generated')
      }
    } catch (error) {
      console.error('Error generating image:', error)
      toast.error(`Failed to generate image: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsGeneratingImage(false)
    }
  }
  
  // Emoji state
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [emojiSearch, setEmojiSearch] = useState('')
  const [selectedEmojiCategory, setSelectedEmojiCategory] = useState('frequently-used')
  
  // Brand DNA state
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)

  // Load brand DNA
  useEffect(() => {
    const loadBrandDna = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const dnaData = brandDnaDoc.data() as BrandDNA
          setBrandDna(dnaData)
        } else {
          setBrandDna({
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name
            },
            contentGuidelines: {}
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
      }
    }

    loadBrandDna()
  }, [currentWorkspace])

  // Set default campaign if only one exists
  useEffect(() => {
    if (campaigns.length === 1 && !selectedCampaign) {
      setSelectedCampaign(campaigns[0].id)
    }
  }, [campaigns, selectedCampaign, setSelectedCampaign])

  // Dynamic placeholder suggestions
  const generatePlaceholders = useMemo(() => [
    "Write a post about our new product...",
    "Create engaging content about...",
    "Generate a post that highlights...",
    "Write something about our brand...",
    "Create content for our audience...",
    "Generate a post with a call to action...",
  ], [])

  const refinePlaceholders = useMemo(() => [
    "Make it more casual...",
    "Add a call to action...",
    "Make it shorter...",
    "Add more energy...",
    "Make it more professional...",
    "Add emojis...",
  ], [])

  // Get current placeholder based on content state
  const hasContent = content.trim()
  const currentPlaceholders = hasContent ? refinePlaceholders : generatePlaceholders
  const currentPlaceholder = currentPlaceholders[placeholderIndex % currentPlaceholders.length]
  const [placeholderKey, setPlaceholderKey] = useState(0)

  // Rotate placeholder every 4 seconds and reset when content changes
  useEffect(() => {
    // Reset index when content changes
    setPlaceholderIndex(0)
    setPlaceholderKey(0)
    
    const placeholders = hasContent ? refinePlaceholders : generatePlaceholders
    const interval = setInterval(() => {
      setPlaceholderIndex((prev) => {
        const nextIndex = (prev + 1) % placeholders.length
        // Trigger animation by updating key
        setPlaceholderKey((k) => k + 1)
        return nextIndex
      })
    }, 4000)

    return () => clearInterval(interval)
  }, [hasContent, generatePlaceholders, refinePlaceholders])

  // Set default date/time for scheduling
  useEffect(() => {
    if (publishMode === 'schedule' && !scheduledDate) {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      setScheduledDate(tomorrow.toISOString().split('T')[0])
      setScheduledTime('09:00')
    }
  }, [publishMode, scheduledDate, setScheduledDate, setScheduledTime])

  // Resize textarea based on available space
  const resizeTextarea = useCallback(() => {
    const textarea = textareaRef.current
    const container = textareaContainerRef.current
    if (!textarea || !container) return

    // Reset height to auto to get accurate scrollHeight
    textarea.style.height = 'auto'
    
    // Get available space in container
    // The container already accounts for reserved media space via flexbox layout
    const containerHeight = container.offsetHeight
    const contentHeight = textarea.scrollHeight
    
    // Always fill available space, but allow content to expand beyond if needed
    const minHeight = 200
    const maxHeight = Math.max(minHeight, containerHeight)
    
    // Use the larger of available height or content height to fill space
    const newHeight = Math.max(maxHeight, contentHeight)
    
    textarea.style.height = newHeight + 'px'
  }, [])

  // Resize textarea when content changes
  useEffect(() => {
    resizeTextarea()
  }, [content, resizeTextarea])

  // Use ResizeObserver to handle container size changes
  useEffect(() => {
    const container = textareaContainerRef.current
    if (!container) return

    const resizeObserver = new ResizeObserver(() => {
      resizeTextarea()
    })

    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
    }
  }, [resizeTextarea])

  // Also handle window resize as fallback
  useEffect(() => {
    const handleResize = () => {
      resizeTextarea()
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [resizeTextarea])

  // Resize textarea when switching back from draft selection view
  useEffect(() => {
    if (!showDraftSelection) {
      // Use requestAnimationFrame to ensure the DOM has fully updated before resizing
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resizeTextarea()
        })
      })
    }
  }, [showDraftSelection, resizeTextarea])

  const insertEmoji = (emoji: string) => {
    setContent(content + emoji)
    setShowEmojiPicker(false)
  }

  const handleAIPrompt = async () => {
    if (!currentWorkspace || !brandDna?.brandIdentity?.brandName) {
      toast.error(tToasts('brandDnaNotLoaded'))
      return
    }

    if (!aiPrompt.trim()) {
      toast.error(tToasts('enterPrompt'))
      return
    }

    const isRefinement = content.trim().length > 0
    const hasExistingMedia = mediaFiles.length > 0
    
    // Determine what to refine based on refinement mode
    // If no media exists, force text-only refinement
    const effectiveRefinementMode = isRefinement && !hasExistingMedia ? 'text' : refinementMode
    const refineText = isRefinement && (effectiveRefinementMode === 'text' || effectiveRefinementMode === 'both')
    const refineImage = isRefinement && hasExistingMedia && (effectiveRefinementMode === 'image' || effectiveRefinementMode === 'both')
    const generateNewImage = !isRefinement && generateImage

    setIsGenerating(refineText || refineImage || generateNewImage)
    setIsGeneratingText(refineText || (!isRefinement && !generateNewImage))
    
    // Set image generation state if generating or refining image
    if (refineImage || generateNewImage) {
      setIsGeneratingImage(true)
      // Track which image is being refined (use first image index if refining)
      if (refineImage && !generateNewImage && mediaFiles.length > 0) {
        setRefiningImageIndex(0)
      } else {
        setRefiningImageIndex(null)
      }
    } else {
      setRefiningImageIndex(null)
    }

    try {
      // Refine text if needed
      if (refineText) {
        // Extract uploaded media URLs from mediaFiles (prefer firebaseUrl, filter out blob URLs)
        const uploadedMediaUrls = mediaFiles
          .map(file => file.firebaseUrl || (file.preview && !file.preview.startsWith('blob:') ? file.preview : null))
          .filter((url): url is string => !!url)
        
        // Get Firebase auth token
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();

        if (!token) {
          throw new Error('Not authenticated');
        }

        const response = await fetch('/api/ai/generate-text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId: currentWorkspace.id,
            brandName: brandDna.brandIdentity.brandName,
            existingContent: content,
            refinementPrompt: aiPrompt,
            format: ['Text-only'], // Always refine text separately, image is handled separately
            mediaUrls: uploadedMediaUrls.length > 0 ? uploadedMediaUrls : undefined,
          })
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || errorData.details || 'Failed to refine text')
        }

        const result = await response.json()
        
        if (result.success && result.content) {
          setContent(result.content)
          if (refinementMode === 'both') {
            // Don't show success toast yet, wait for image refinement
          } else {
            toast.success(tToasts('textRefined'))
          }
        } else {
          throw new Error('No content generated')
        }
      }

      // Refine image separately if needed
      if (refineImage && !refineText) {
        // Only refine image, not text
        // Convert existing image to base64 for the API
        let existingImageBase64: string | undefined
        let existingImageMimeType: string | undefined
        
        if (mediaFiles[0]) {
          try {
            existingImageBase64 = await imageToBase64(mediaFiles[0])
            // Determine mime type from file or default to png
            existingImageMimeType = mediaFiles[0].file?.type || 'image/png'
            console.log('✅ Image converted to base64 for refinement', {
              hasBase64: !!existingImageBase64,
              base64Length: existingImageBase64?.length,
              mimeType: existingImageMimeType,
            })
          } catch (error) {
            console.error('Error converting image to base64:', error)
            toast.error(`Failed to process existing image: ${error instanceof Error ? error.message : 'Unknown error'}. Refining without image reference.`)
            // Continue without image reference - API will generate new image
          }
        } else {
          console.warn('⚠️ No media file found for image refinement')
        }
        
        const requestBody = {
          workspaceId: currentWorkspace.id,
          brandName: brandDna.brandIdentity.brandName,
          postText: content,
          refinementPrompt: aiPrompt,
          existingImageBase64, // Pass base64 image data
          existingImageMimeType, // Pass mime type
        }
        
        console.log('📤 Sending image refinement request', {
          hasExistingImage: !!existingImageBase64,
          imageSize: existingImageBase64?.length,
          mimeType: existingImageMimeType,
        })

        const imageToken = await user?.getIdToken()
        const response = await fetch('/api/ai/generate-image', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${imageToken}`,
          },
          body: JSON.stringify(requestBody)
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || errorData.details || 'Failed to refine image')
        }

        const result = await response.json()
        
        if (result.success && result.image?.base64Data) {
          try {
            const newMediaFile = processBase64Image(result.image.base64Data, result.image.mimeType || 'image/png')
            // Replace the first image (assuming single image refinement)
            const updatedMediaFiles = [...mediaFiles]
            if (updatedMediaFiles.length > 0) {
              // Revoke old blob URL if it exists
              if (updatedMediaFiles[0].preview?.startsWith('blob:')) {
                URL.revokeObjectURL(updatedMediaFiles[0].preview)
              }
              updatedMediaFiles[0] = newMediaFile
            } else {
              updatedMediaFiles.push(newMediaFile)
            }
            setMediaFiles(updatedMediaFiles)
            setRefiningImageIndex(null)
            toast.success(tToasts('imageRefined'))
          } catch (imageError) {
            console.error('Error processing refined image:', imageError)
            setRefiningImageIndex(null)
            toast.error(`Failed to process refined image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
          }
        } else {
          setRefiningImageIndex(null)
          throw new Error('No image generated')
        }
      }

      // Refine both text and image
      if (refineText && refineImage && refinementMode === 'both') {
        // Text refinement already handled above, now refine image using the refined content
        // Convert existing image to base64 for the API
        let existingImageBase64: string | undefined
        let existingImageMimeType: string | undefined
        
        if (mediaFiles[0]) {
          try {
            existingImageBase64 = await imageToBase64(mediaFiles[0])
            // Determine mime type from file or default to png
            existingImageMimeType = mediaFiles[0].file?.type || 'image/png'
          } catch (error) {
            console.error('Error converting image to base64:', error)
            toast.error(`Failed to process existing image: ${error instanceof Error ? error.message : 'Unknown error'}. Refining without image reference.`)
            // Continue without image reference - API will generate new image
          }
        }
        
        const generateImageToken = await user?.getIdToken()
        const imageResponse = await fetch('/api/posts/generate-image', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${generateImageToken}`,
          },
          body: JSON.stringify({
            workspaceId: currentWorkspace.id,
            brandName: brandDna.brandIdentity.brandName,
            postText: content, // Use refined content
            refinementPrompt: aiPrompt,
            existingImageBase64, // Pass base64 image data
            existingImageMimeType, // Pass mime type
          })
        })

        if (!imageResponse.ok) {
          const errorData = await imageResponse.json()
          throw new Error(errorData.error || errorData.details || 'Failed to refine image')
        }

        const imageResult = await imageResponse.json()
        
        if (imageResult.success && imageResult.image?.base64Data) {
          try {
            const newMediaFile = processBase64Image(imageResult.image.base64Data, imageResult.image.mimeType || 'image/png')
            // Replace existing images
            const updatedMediaFiles = [...mediaFiles]
            if (updatedMediaFiles.length > 0) {
              if (updatedMediaFiles[0].preview?.startsWith('blob:')) {
                URL.revokeObjectURL(updatedMediaFiles[0].preview)
              }
              updatedMediaFiles[0] = newMediaFile
            } else {
              updatedMediaFiles.push(newMediaFile)
            }
            setMediaFiles(updatedMediaFiles)
            setRefiningImageIndex(null)
            toast.success('Text and image refined successfully!')
          } catch (imageError) {
            console.error('Error processing refined image:', imageError)
            setRefiningImageIndex(null)
            toast.error(`Failed to process refined image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
          }
        } else {
          setRefiningImageIndex(null)
          throw new Error('No image generated')
        }
      }

      // Generate new content (not refinement)
      if (!isRefinement) {
        // Extract uploaded media URLs from mediaFiles (prefer firebaseUrl, filter out blob URLs)
        const uploadedMediaUrls = mediaFiles
          .map(file => file.firebaseUrl || (file.preview && !file.preview.startsWith('blob:') ? file.preview : null))
          .filter((url): url is string => !!url)
        
        // Get Firebase auth token
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();

        if (!token) {
          throw new Error('Not authenticated');
        }

        const response = await fetch('/api/ai/generate-text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId: currentWorkspace.id,
            brandName: brandDna.brandIdentity.brandName,
            campaign: {
              name: 'General Content',
            },
            userPrompt: aiPrompt, // User prompt takes highest priority
            format: generateNewImage ? ['Text+Image'] : ['Text-only'],
            mediaUrls: uploadedMediaUrls.length > 0 ? uploadedMediaUrls : undefined,
          })
        })

        if (!response.ok) {
          const errorData = await response.json()
          throw new Error(errorData.error || errorData.details || 'Failed to process AI request')
        }

        const result = await response.json()
        
        if (result.success && result.content) {
          setContent(result.content)
          setAiPrompt('')
          toast.success(tToasts('aiContentGenerated'))
          
          // Handle generated image if present
          if (result.image?.base64Data) {
            try {
              const newMediaFile = processBase64Image(result.image.base64Data, result.image.mimeType || 'image/png')
              setMediaFiles([...mediaFiles, newMediaFile])
            } catch (imageError) {
              console.error('Error processing generated image:', imageError)
              toast.error(`Failed to process generated image: ${imageError instanceof Error ? imageError.message : 'Unknown error'}`)
            }
          }
        } else {
          throw new Error('No content generated')
        }
      }

      // Clear prompt after successful refinement/generation
      if (refineText || !isRefinement) {
        setAiPrompt('')
      }
    } catch (error) {
      console.error('Error processing AI request:', error)
      toast.error(`Failed to process AI request: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsGenerating(false)
      setIsGeneratingText(false)
      setIsGeneratingImage(false)
      setRefiningImageIndex(null)
    }
  }

  const handleSubmit = useCallback(async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a post')
      return
    }

    if (!currentWorkspace) {
      toast.error(tToasts('noWorkspaceSelected'))
      return
    }

    const currentContent = contentRef.current
    const currentPlatforms = selectedPlatformsRef.current
    const currentPublishMode = publishModeRef.current
    const currentScheduledDate = scheduledDateRef.current
    const currentScheduledTime = scheduledTimeRef.current
    const currentCampaign = selectedCampaignRef.current

    if (!currentContent.trim()) {
      toast.error('Please enter post content')
      return
    }

    if (currentPlatforms.length === 0) {
      toast.error(tToasts('selectAtLeastOnePlatform'))
      return
    }

    // Map selected platform account IDs to platform names
    const selectedPlatformNames = new Set<string>()
    for (const accountId of currentPlatforms) {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (account?.platform) {
        selectedPlatformNames.add(account.platform)
      }
    }

    // Validate media requirements using platform specs
    const hasVideoFiles = mediaFiles.some(file => file.type === 'video')
    const hasImageFiles = mediaFiles.some(file => file.type === 'image')
    const hasImageOrVideoFiles = hasImageFiles || hasVideoFiles

    // Validate required media for each selected platform
    const platformsMissingMedia: string[] = []
    for (const accountId of currentPlatforms) {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (!account) continue

      const platform = account.platform.toLowerCase()
      const requiredTypes = getRequiredMediaTypes(platform)
      
      if (requiredTypes.length > 0) {
        const hasRequiredMedia = requiredTypes.some(type => {
          if (type === 'video') return hasVideoFiles
          if (type === 'image') return hasImageOrVideoFiles
          return false
        })
        
        if (!hasRequiredMedia) {
          const specs = getPlatformSpecs(platform)
          const platformName = specs?.displayName || platform
          platformsMissingMedia.push(platformName)
        }
      }
    }

    if (platformsMissingMedia.length > 0) {
      const requiredTypes = getRequiredMediaTypes(platformsMissingMedia[0].toLowerCase())
      const mediaTypeNames = requiredTypes.map(t => t === 'video' ? 'video' : 'image or video').join(' or ')
      toast.error(`${platformsMissingMedia.join(' and ')} require${platformsMissingMedia.length === 1 ? 's' : ''} at least one ${mediaTypeNames}. Please add media to your post.`)
      setIsSubmitting(false)
      return
    }

    // Use selected campaign or first campaign as default, but allow posts without campaigns
    const campaignId = currentCampaign || campaigns[0]?.id || null

    setIsSubmitting(true)
    try {
      let scheduledDateTime: Date
      
      if (currentPublishMode === 'now') {
        scheduledDateTime = new Date()
        // Add 1 minute to ensure it's in the future
        scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)
      } else {
        if (!currentScheduledDate || !currentScheduledTime) {
          toast.error(tToasts('selectScheduledDateTime'))
          setIsSubmitting(false)
          return
        }
        scheduledDateTime = new Date(currentScheduledDate)
        const [hours, minutes] = currentScheduledTime.split(':')
        scheduledDateTime.setHours(parseInt(hours), parseInt(minutes), 0, 0)
      }

      // Use existing Firebase URLs or upload new files
      let mediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        // Check if files already have Firebase URLs (uploaded to workspace media)
        const filesNeedingUpload = mediaFiles.filter(file => {
          // If preview is a Firebase URL, it's already uploaded
          return !(file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
        })

        if (filesNeedingUpload.length > 0) {
          try {
            toast.info(tToasts('uploadingMedia'))
            const uploadPromises = filesNeedingUpload.map(async (mediaFile) => {
              return await StorageService.uploadPostMedia(user.uid, mediaFile.file)
            })
            const newUrls = await Promise.all(uploadPromises)
            
            // Combine existing Firebase URLs with newly uploaded ones
            const existingUrls = mediaFiles
              .filter(file => file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
              .map(file => file.preview)
            
            mediaUrls = [...existingUrls, ...newUrls]
          } catch (error) {
            console.error('Error uploading media files:', error)
            toast.error(tToasts('failedUploadMedia'))
            setIsSubmitting(false)
            return
          }
        } else {
          // All files already have Firebase URLs
          mediaUrls = mediaFiles
            .map(file => file.preview)
            .filter((url): url is string => !!url && url.startsWith('http'))
        }
      }

      // Build content object
      const postContent: ScheduledPost['content'] = {
        text: currentContent
      }

      if (mediaUrls.length > 0) {
        postContent.mediaUrls = mediaUrls
      }

      // Call the API to create the post
      const createToken = await user.getIdToken()
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${createToken}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
          campaignId: campaignId,
          content: postContent,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: currentPlatforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        
        // Check if this is a token validation error with specific accounts
        if (errorData.failedAccounts && Array.isArray(errorData.failedAccounts) && errorData.failedAccounts.length > 0) {
          const platformNames = errorData.failedAccounts
            .map((acc: { platform: string; accountName: string }) => 
              `${acc.accountName} (${acc.platform.charAt(0).toUpperCase() + acc.platform.slice(1)})`
            )
            .join(', ')
          
          throw new Error(`Please reconnect: ${platformNames}`)
        }
        
        throw new Error(errorData.error || 'Failed to create post')
      }

      toast.success(currentPublishMode === 'now' ? 'Post published successfully!' : 'Post scheduled successfully!')
      
      // Reset form
      setContent('')
      setMediaFiles([])
      setSelectedPlatforms([])
      if (campaigns.length > 1) {
        setSelectedCampaign('')
      }
      if (currentPublishMode === 'schedule') {
        setScheduledDate('')
        setScheduledTime('')
      }
      
      onSuccess?.()
    } catch (error) {
      console.error('Error creating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to create post. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }, [user, currentWorkspace, campaigns, mediaFiles, socialAccounts, onSuccess, setContent, setMediaFiles, setScheduledDate, setScheduledTime, setSelectedCampaign, setSelectedPlatforms, tToasts])

  // Expose publish handler to parent - use refs to avoid infinite loops
  const onPublishReadyRef = useRef(onPublishReady)
  const handleSubmitRef = useRef(handleSubmit)
  const lastCanPublishRef = useRef<boolean | null>(null)
  const lastIsSubmittingRef = useRef<boolean | null>(null)
  
  useEffect(() => {
    onPublishReadyRef.current = onPublishReady
  }, [onPublishReady])
  
  useEffect(() => {
    handleSubmitRef.current = handleSubmit
  }, [handleSubmit])

  useEffect(() => {
    if (onPublishReadyRef.current) {
      const canPublish = !!content.trim() && selectedPlatforms.length > 0
      
      // Only call if state actually changed to prevent infinite loops
      if (
        lastCanPublishRef.current !== canPublish ||
        lastIsSubmittingRef.current !== isSubmitting
      ) {
        lastCanPublishRef.current = canPublish
        lastIsSubmittingRef.current = isSubmitting
        onPublishReadyRef.current(() => handleSubmitRef.current(), isSubmitting, canPublish)
      }
    }
  }, [content, selectedPlatforms.length, isSubmitting])

  // Handle preview click for drafts table
  const handlePreviewClick = (row: PostPlatformRow & { platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> }, e: React.MouseEvent) => {
    e.stopPropagation()
    setMobilePreviewPost(row.post)
    setMobilePreviewPlatform(row.platform)
    setMobilePreviewAccount(row.account)
    
    // If platformAccounts are provided (from posts view), use them for the account selector
    if (row.platformAccounts && row.platformAccounts.length > 0) {
      setMobilePreviewPlatformAccounts(row.platformAccounts)
    } else {
      // For publications view, get platform accounts from the post
      const platformAccounts = getPostPlatformAccounts(row.post, socialAccounts)
      setMobilePreviewPlatformAccounts(platformAccounts)
    }
  }

  return (
    <Card className="border-gray-300 bg-white shadow-sm hover:shadow-md transition-shadow duration-300 p-5 sm:p-7 h-full flex flex-col overflow-hidden">
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="flex flex-col flex-1 min-h-0 space-y-4 sm:space-y-5 overflow-hidden">
          {/* Header */}
          <div className="flex items-center gap-3 sm:gap-4 pb-2 border-b border-gray-100 flex-shrink-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-gradient-to-br from-purple-500/10 to-purple-600/10 flex items-center justify-center flex-shrink-0 shadow-sm ring-1 ring-purple-500/10">
            <Sparkles className="w-6 h-6 sm:w-7 sm:h-7 text-purple-600" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">Create a post</h2>
            <p className="text-sm text-gray-500 mt-0.5">Craft engaging content that resonates with your audience</p>
          </div>
          {showDraftSelection ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onHideDraftSelection}
              className="border-gray-300 bg-white hover:bg-gray-50"
              disabled={!onHideDraftSelection}
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Go back
            </Button>
          ) : (
            onShowDraftSelection && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onShowDraftSelection}
                className="border-gray-300 bg-white hover:bg-gray-50"
                disabled={isLoadingDrafts}
              >
                <FileIcon className="w-4 h-4 mr-2" />
                {isLoadingDrafts ? 'Loading...' : 'Load draft'}
              </Button>
            )
          )}
        </div>

        {/* Draft Selection View */}
        {showDraftSelection ? (
          <div className="flex-1 overflow-y-auto">
            {isLoadingDrafts ? (
              <div className="flex items-center justify-center py-8">
                <div className="text-gray-500">Loading drafts...</div>
              </div>
            ) : availableDrafts.length === 0 ? (
              <div className="flex items-center justify-center py-8">
                <div className="text-gray-500">No drafts available</div>
                {process.env.NODE_ENV === 'development' && (
                  <div className="mt-2 text-xs text-gray-400">
                    Debug: availableDrafts.length = {availableDrafts.length}, isLoadingDrafts = {String(isLoadingDrafts)}
                  </div>
                )}
              </div>
            ) : (() => {
              console.log('Rendering drafts:', availableDrafts.length, 'socialAccounts:', socialAccounts.length)
              // Transform drafts into PostsTableView format - using same logic as posts page
              const draftRows: (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[] = availableDrafts.map(draft => {
                const platformAccounts = getPostPlatformAccounts(draft, socialAccounts)
                // Pass platformAccounts to ensure we check ALL target accounts, including multiple accounts of the same platform
                const overallStatus = getPostOverallStatus(draft, socialAccounts, platformAccounts)
                
                return {
                  post: draft,
                  platform: 'multiple', // Indicates multiple platforms
                  account: null, // No single account for content pieces
                  platformStatus: overallStatus,
                  platformAccounts // Store all platforms for display
                } as PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }
              })

              // Sort drafts - using same logic as posts page
              const sortedDraftRows = [...draftRows].sort((a, b) => {
                let comparison = 0
                
                switch (draftSortBy) {
                  case 'date':
                    // Use scheduledFor if available, otherwise fall back to updatedAt (same as posts page)
                    const dateA = a.post.scheduledFor?.getTime() || a.post.updatedAt.getTime()
                    const dateB = b.post.scheduledFor?.getTime() || b.post.updatedAt.getTime()
                    comparison = dateA - dateB
                    break
                  case 'status':
                    comparison = a.platformStatus.localeCompare(b.platformStatus)
                    break
                  case 'platform':
                    // For posts view, compare by number of platforms (same as posts page)
                    const platformsA = a.platformAccounts?.length || 0
                    const platformsB = b.platformAccounts?.length || 0
                    comparison = platformsA - platformsB
                    break
                  case 'created':
                    comparison = (a.post.createdAt?.getTime() || 0) - (b.post.createdAt?.getTime() || 0)
                    break
                }
                
                return draftSortOrder === 'asc' ? comparison : -comparison
              })

              return (
                <PostsTableView
                  rows={sortedDraftRows}
                  campaigns={campaigns}
                  loading={isLoadingDrafts}
                  sortBy={draftSortBy}
                  sortOrder={draftSortOrder}
                  onSortChange={(column) => {
                    if (draftSortBy === column) {
                      setDraftSortOrder(draftSortOrder === 'asc' ? 'desc' : 'asc')
                    } else {
                      setDraftSortBy(column)
                      setDraftSortOrder('asc')
                    }
                  }}
                  onPreviewClick={handlePreviewClick}
                  onEditPost={(post) => {
                    onLoadDraft?.(post)
                  }}
                  onDeletePost={() => {}}
                  onRowClick={(post) => {
                    onLoadDraft?.(post)
                  }}
                  hideCardWrapper={true}
                />
              )
            })()}
          </div>
        ) : (
          <>
            {/* Text Input */}
            <div ref={textareaContainerRef} className="relative flex-1 min-h-0 flex flex-col">
          <Textarea
            ref={textareaRef}
            placeholder={isGenerating ? "" : t('placeholder')}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              // Resize after state update
              setTimeout(resizeTextarea, 0)
            }}
            rows={8}
            maxLength={FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
            className={cn(
              "border-gray-300 hover:bg-gray-50 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 text-base sm:text-lg resize-none placeholder:text-gray-500 min-h-[200px] w-full transition-all duration-200 rounded-lg px-4 py-3",
              isGeneratingText ? "bg-gray-200 text-gray-600" : "bg-gray-100"
            )}
            style={{
              overflow: 'hidden'
            }}
            onInput={resizeTextarea}
            disabled={isGeneratingText}
          />
          {/* Centered Loading Component */}
          {isGeneratingText && (
            <div className="absolute inset-0 bg-gray-200/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10 pointer-events-none">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-gray-600" />
                <p className="text-gray-600 text-sm font-medium">{t('refiningContent')}</p>
              </div>
            </div>
          )}
          {/* Character Count */}
          {!isGeneratingText && (
            <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
              <span className={`text-xs font-medium px-2 py-0.5 rounded ${
                content.length > FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT * 0.9
                  ? 'text-red-500 bg-red-50'
                  : content.length > FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT * 0.75
                  ? 'text-orange-500 bg-orange-50'
                  : 'text-gray-500 bg-gray-100'
              }`}>
                {content.length}/{FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
              </span>
            </div>
          )}
        </div>

        {/* Media Preview - Reserved space for media files */}
        <div className="min-h-[100px] flex-shrink-0">
          <div className="flex flex-wrap gap-3">
            {/* Display existing media files */}
            {mediaFiles.map((media, index) => (
              <div 
                key={`media-${index}`}
                className="relative group w-20 h-20 rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity duration-200 border-2 border-gray-200"
                onClick={() => {
                  setPreviewIndex(index)
                  setPreviewDialogOpen(true)
                }}
              >
                {media.type === 'image' ? (
                  <Image
                    src={media.preview}
                    alt={`Upload ${index + 1}`}
                    width={80}
                    height={80}
                    className="w-full h-full object-cover"
                  />
                ) : media.type === 'video' ? (
                  <video
                    src={media.preview}
                    className="w-full h-full object-cover"
                  />
                ) : media.type === 'pdf' ? (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-blue-500 to-blue-600">
                    <FileIcon className="w-7 h-7 text-white" />
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-400 to-gray-500">
                    <FileIcon className="w-7 h-7 text-white" />
                  </div>
                )}
                {/* Skeleton overlay when refining this specific image */}
                {refiningImageIndex === index && (
                  <div className="absolute inset-0 bg-accent/20 dark:bg-accent/30 flex items-center justify-center z-20">
                    <Skeleton className="w-full h-full bg-accent/20 dark:bg-accent/30" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Loader2 className="h-5 w-5 text-gray-400 animate-spin" />
                    </div>
                  </div>
                )}
                {/* Remove button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setMediaFiles(mediaFiles.filter((_, i) => i !== index))
                    URL.revokeObjectURL(media.preview)
                  }}
                  className="absolute top-1.5 right-1.5 bg-black/70 hover:bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-all duration-200 shadow-lg hover:scale-110 z-10"
                  aria-label="Remove media"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
            
            {/* Image Generation Skeleton - Only show when generating NEW image (not refining) */}
            {isGeneratingImage && refiningImageIndex === null && (
              <div className="relative w-20 h-20 rounded-lg overflow-hidden border-2 border-accent/30">
                <Skeleton className="w-full h-full bg-accent/20 dark:bg-accent/30" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="h-5 w-5 text-gray-400 animate-spin" />
                </div>
              </div>
            )}
            
            {/* Single placeholder rectangle - only show when there's space and no image generating */}
            {!isGeneratingImage && (
              <button
                onClick={() => setMediaSelectionDialogOpen(true)}
                className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 hover:border-purple-400 hover:bg-purple-50 transition-all duration-200 flex items-center justify-center group"
                aria-label="Add media"
              >
                <Upload className="w-6 h-6 text-gray-400 group-hover:text-purple-500 transition-colors" />
              </button>
            )}
          </div>
        </div>

        {/* Media Preview Dialog */}
        {mediaFiles.length > 0 && (
          <MediaPreviewDialog
            mediaUrls={mediaFiles.map(m => m.preview || '').filter(Boolean)}
            initialIndex={previewIndex}
            open={previewDialogOpen}
            onOpenChange={setPreviewDialogOpen}
          />
        )}

        {/* Media Selection Dialog */}
        {currentWorkspace && (
          <MediaSelectionDialog
            open={mediaSelectionDialogOpen}
            onOpenChange={setMediaSelectionDialogOpen}
            onSelectMedia={(newFiles) => {
              // Check for mixing violations
              const allMediaFiles = [...mediaFiles, ...newFiles]
              const hasImages = allMediaFiles.some(f => f.type === 'image')
              const hasVideos = allMediaFiles.some(f => f.type === 'video')

              const selectedPlatformNames = new Set<string>()
              selectedPlatforms.forEach(accountId => {
                const account = socialAccounts.find(acc => acc.id === accountId)
                if (account?.platform) {
                  selectedPlatformNames.add(account.platform.toLowerCase())
                }
              })

              let hasMixingViolation = false
              selectedPlatformNames.forEach(platform => {
                const specs = getPlatformSpecs(platform)
                if (specs && hasImages && hasVideos && !specs.canMixImageAndVideo) {
                  toast.error(`${specs.displayName} does not allow mixing images and videos in the same post.`)
                  hasMixingViolation = true
                }
              })

              if (!hasMixingViolation) {
                setMediaFiles([...mediaFiles, ...newFiles])
              }
            }}
            workspaceId={currentWorkspace.id}
            selectedPlatforms={selectedPlatforms}
            socialAccounts={socialAccounts}
            existingMediaFiles={mediaFiles}
            acceptTypes={(() => {
              const selectedPlatformNames = new Set<string>()
              selectedPlatforms.forEach(accountId => {
                const account = socialAccounts.find(acc => acc.id === accountId)
                if (account?.platform) {
                  selectedPlatformNames.add(account.platform.toLowerCase())
                }
              })

              const acceptTypes = new Set<string>()
              selectedPlatformNames.forEach(platform => {
                const specs = getPlatformSpecs(platform)
                if (specs) {
                  Object.values(specs.mediaTypes).forEach(typeSpec => {
                    if (typeSpec) {
                      typeSpec.mimeTypes.forEach(mime => {
                        if (mime !== 'image/svg+xml' && mime !== 'image/webp') {
                          acceptTypes.add(mime)
                        }
                      })
                    }
                  })
                }
              })

              if (acceptTypes.size === 0) {
                return 'image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*'
              } else {
                const filteredTypes = Array.from(acceptTypes).filter(type => type !== 'image/svg+xml' && type !== 'image/webp')
                if (filteredTypes.includes('image/*')) {
                  filteredTypes.splice(filteredTypes.indexOf('image/*'), 1)
                  filteredTypes.push('image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/avif', 'image/apng')
                }
                return filteredTypes.join(',')
              }
            })()}
          />
        )}

        {/* Unified AI Prompt Input */}
        <div className="space-y-2.5">
          {/* Refinement Mode Selector - Show when there's existing content */}
          {content.trim() && (
            <div className="flex items-center gap-2 text-xs text-gray-600 mb-1">
              <span className="font-medium">Refine:</span>
              <div className="flex gap-1">
                <button
                  onClick={() => setRefinementMode('text')}
                  className={cn(
                    "px-2.5 py-1 rounded-md transition-colors duration-200",
                    refinementMode === 'text'
                      ? "bg-purple-100 text-purple-700 font-medium"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  )}
                  disabled={isGenerating}
                >
                  Text
                </button>
                {mediaFiles.length > 0 && (
                  <>
                    <button
                      onClick={() => setRefinementMode('image')}
                      className={cn(
                        "px-2.5 py-1 rounded-md transition-colors duration-200",
                        refinementMode === 'image'
                          ? "bg-purple-100 text-purple-700 font-medium"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      )}
                      disabled={isGenerating}
                    >
                      Image
                    </button>
                    <button
                      onClick={() => setRefinementMode('both')}
                      className={cn(
                        "px-2.5 py-1 rounded-md transition-colors duration-200",
                        refinementMode === 'both'
                          ? "bg-purple-100 text-purple-700 font-medium"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      )}
                      disabled={isGenerating}
                    >
                      Both
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          <div className="flex gap-2.5">
            <div className="flex-1 relative">
              <Input
                placeholder=" "
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !isGenerating) {
                    e.preventDefault()
                    handleAIPrompt()
                  }
                }}
                className="border-gray-300 bg-gray-100 hover:bg-gray-50 focus:bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all duration-200 h-11 pr-4 pl-4"
                disabled={isGenerating}
              />
              {!aiPrompt && (
                <div className="absolute left-4 top-0 h-11 flex items-center pointer-events-none overflow-hidden w-[calc(100%-2rem)]">
                  <span
                    key={placeholderKey}
                    className="text-gray-500 animate-slide-up whitespace-nowrap block"
                  >
                    {currentPlaceholder}
                  </span>
                </div>
              )}
            </div>
            <Button
              onClick={handleAIPrompt}
              disabled={isGenerating || !aiPrompt.trim()}
              className="bg-palette-navy hover:bg-palette-navy/90 text-white whitespace-nowrap h-11 px-5 shadow-md hover:shadow-lg transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {content.trim() 
                    ? (refinementMode === 'both' && mediaFiles.length > 0 ? 'Refining both...' 
                       : refinementMode === 'image' && mediaFiles.length > 0 ? 'Refining image...' 
                       : 'Refining text...')
                    : 'Generating...'}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  {content.trim() 
                    ? (refinementMode === 'both' && mediaFiles.length > 0 ? 'Refine Both' 
                       : refinementMode === 'image' && mediaFiles.length > 0 ? 'Refine Image' 
                       : 'Refine Text')
                    : 'Generate'}
                </>
              )}
            </Button>
          </div>

          {/* Action Bar */}
          <div>
          <TooltipProvider delayDuration={300}>
            <div className="flex items-center gap-2">
              {/* Emoji */}
              <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
                <Tooltip>
                  <PopoverTrigger asChild>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-gray-600 hover:text-purple-600 hover:bg-purple-50 p-2.5 rounded-lg transition-colors duration-200"
                      >
                        <Smile className="w-5 h-5" />
                      </Button>
                    </TooltipTrigger>
                  </PopoverTrigger>
                  <TooltipContent className="bg-gray-900 text-white">
                    <p>Add emoji</p>
                  </TooltipContent>
                </Tooltip>
              <PopoverContent className="w-[calc(100vw-2rem)] sm:w-96 max-w-[400px] bg-white border-gray-300 p-0" align="start">
                <div className="flex flex-col h-[300px] sm:h-[400px] max-h-[70vh]">
                  {/* Header */}
                  <div className="p-4 border-b border-gray-200">
                    <h3 className="font-semibold text-palette-navy mb-2">Emojis</h3>
                    <p className="text-sm text-gray-500 mb-3">Click an emoji to add it to your post</p>
                    
                    {/* Search */}
                    <div className="relative">
                      <Input
                        placeholder="Search"
                        value={emojiSearch}
                        onChange={(e) => setEmojiSearch(e.target.value)}
                        className="pl-8 border-gray-300"
                      />
                      <svg className="w-4 h-4 absolute left-2.5 top-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                    </div>
                  </div>

                  {/* Categories */}
                  <div className="flex gap-1 px-4 py-2 border-b border-gray-200 overflow-x-auto">
                    <button
                      onClick={() => setSelectedEmojiCategory('frequently-used')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'frequently-used' ? 'bg-purple-100' : ''}`}
                      title="Frequently Used"
                    >
                      <span className="text-xl">🕐</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('smileys')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'smileys' ? 'bg-purple-100' : ''}`}
                      title="Smileys & People"
                    >
                      <span className="text-xl">😊</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('animals')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'animals' ? 'bg-purple-100' : ''}`}
                      title="Animals & Nature"
                    >
                      <span className="text-xl">🐶</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('food')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'food' ? 'bg-purple-100' : ''}`}
                      title="Food & Drink"
                    >
                      <span className="text-xl">🍎</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('activities')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'activities' ? 'bg-purple-100' : ''}`}
                      title="Activities"
                    >
                      <span className="text-xl">⚽</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('travel')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'travel' ? 'bg-purple-100' : ''}`}
                      title="Travel & Places"
                    >
                      <span className="text-xl">🚗</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('objects')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'objects' ? 'bg-purple-100' : ''}`}
                      title="Objects"
                    >
                      <span className="text-xl">💡</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('symbols')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'symbols' ? 'bg-purple-100' : ''}`}
                      title="Symbols"
                    >
                      <span className="text-xl">🔣</span>
                    </button>
                  </div>

                  {/* Emoji Grid */}
                  <div className="flex-1 overflow-y-auto p-4">
                    {selectedEmojiCategory === 'frequently-used' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Frequently Used</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {['👍', '😊', '😀', '😍', '😆', '😜', '😂', '😭', '😱'].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    
                    {selectedEmojiCategory === 'smileys' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Smileys & People</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂',
                            '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗',
                            '😚', '😙', '🥲', '😋', '😛', '😜', '🤪', '😝', '🤑',
                            '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶',
                            '😏', '😒', '🙄', '😬', '😮‍💨', '🤥', '😌', '😔', '😪',
                            '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵',
                            '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓',
                            '🧐', '😕', '😟', '🙁', '☹️', '😮', '😯', '😲', '😳',
                            '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'animals' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Animals & Nature</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨',
                            '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦',
                            '🐤', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄',
                            '🐝', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🦗', '🕷️',
                            '🌸', '🌺', '🌻', '🌷', '🌹', '🥀', '🌼', '🌵', '🌲',
                            '🌳', '🌴', '🌱', '🍀', '🍃', '🍂', '🍁', '🌾', '🌿'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'food' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Food & Drink</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🍎', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🍈', '🍒',
                            '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦',
                            '🥬', '🥒', '🌶️', '🌽', '🥕', '🧄', '🧅', '🥔', '🍠',
                            '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈',
                            '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🦴', '🌭', '🍔',
                            '🍟', '🍕', '🥪', '🥙', '🧆', '🌮', '🌯', '🥗', '🥘'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'activities' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Activities</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏉', '🥏',
                            '🎱', '🪀', '🏓', '🏸', '🏒', '🏑', '🥍', '🏏', '🥅',
                            '⛳', '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🎽', '🛹',
                            '🛼', '🛷', '⛸️', '🥌', '🎿', '⛷️', '🏂', '🪂', '🏋️',
                            '🤼', '🤸', '🤺', '⛹️', '🤾', '🏌️', '🏇', '🧘', '🏊',
                            '🚴', '🚵', '🎪', '🎭', '🎨', '🎬', '🎤', '🎧', '🎼'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'travel' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Travel & Places</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒',
                            '🚐', '🛻', '🚚', '🚛', '🚜', '🦯', '🦽', '🦼', '🛴',
                            '🚲', '🛵', '🏍️', '🛺', '🚨', '🚔', '🚍', '🚘', '🚖',
                            '🚡', '🚠', '🚟', '🚃', '🚋', '🚞', '🚝', '🚄', '🚅',
                            '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫', '🛬',
                            '🛩️', '💺', '🛰️', '🚀', '🛸', '🚁', '🛶', '⛵', '🚤'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'objects' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Objects</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '💡', '🔦', '🏮', '🪔', '📱', '💻', '⌨️', '🖥️', '🖨️',
                            '🖱️', '🖲️', '🕹️', '🗜️', '💾', '💿', '📀', '📼', '📷',
                            '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠',
                            '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️', '⏲️', '⏰',
                            '🕰️', '⌛', '⏳', '📡', '🔋', '🔌', '💡', '🔦', '🕯️',
                            '🪔', '🧯', '🛢️', '💸', '💵', '💴', '💶', '💷', '🪙'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'symbols' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Symbols</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎',
                            '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝',
                            '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎',
                            '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌',
                            '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️',
                            '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {/* AI Image Generation Toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setGenerateImage(!generateImage)}
                  disabled={isGenerating}
                  className={cn(
                    "p-2.5 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed",
                    generateImage
                      ? "text-purple-600 bg-purple-50 hover:bg-purple-100"
                      : "text-gray-600 hover:text-purple-600 hover:bg-purple-50"
                  )}
                >
                  <ImageIcon className="w-5 h-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent className="bg-gray-900 text-white">
                <p>{generateImage ? "AI image generation enabled" : "Enable AI image generation"}</p>
              </TooltipContent>
            </Tooltip>

            {/* Generate AI Image Button */}
            {content.trim() && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={generateImageFromContent}
                    disabled={isGeneratingImage}
                    className="text-gray-600 hover:text-purple-600 hover:bg-purple-50 p-2.5 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isGeneratingImage ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Sparkles className="w-5 h-5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="bg-gray-900 text-white">
                  <p>Generate AI image for this post</p>
                </TooltipContent>
              </Tooltip>
            )}


            {/* Save Draft Button - Saves and clears the form */}
            {onSaveDraft && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      if (onSaveDraft && content.trim()) {
                        try {
                          // Save the draft first
                          onSaveDraft()
                          // Mark as explicitly saved
                          setIsExplicitlySaved(true)
                          // Wait for save to complete, then clear the form
                          await new Promise(resolve => setTimeout(resolve, 500))
                          // Clear the form after saving (don't show toast, save already shows success)
                          performClearContent(false)
                        } catch (error) {
                          console.error('Error saving draft:', error)
                        }
                      }
                    }}
                    disabled={isSavingDraft || !content.trim()}
                    className="text-gray-600 hover:text-blue-600 hover:bg-blue-50 p-2.5 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSavingDraft ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Save className="w-5 h-5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="bg-gray-900 text-white">
                  <p>Save as draft and clear</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>
          </TooltipProvider>
          </div>
        </div>

        {/* Select Accounts Section */}
        <div className="relative pt-3">
          <button
            onClick={() => setAccountsExpanded(!accountsExpanded)}
            className="text-[10px] font-bold text-palette-navy uppercase tracking-widest flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer py-1 mb-2"
          >
            <div className="w-1 h-1 bg-palette-gold rounded-full" />
            Select Accounts
            <div className="w-1 h-1 bg-palette-gold rounded-full" />
            {accountsExpanded ? (
              <ChevronUp className="h-2.5 w-2.5 ml-0.5" />
            ) : (
              <ChevronDown className="h-2.5 w-2.5 ml-0.5" />
            )}
          </button>
          
          {accountsExpanded && (
            <div className="pb-2">
              <PlatformSelector
                selectedPlatforms={selectedPlatforms}
                onSelectedPlatformsChange={setSelectedPlatforms}
                mode="detailed"
                size="sm"
                mediaFiles={mediaFiles}
                isContentEmpty={!content.trim()}
                allowWrap={false}
              />
            </div>
          )}
        </div>

        {/* Schedule Controls Section */}
        <div className="space-y-3 pt-3">
            {/* Schedule and Publish Mode Toggle with Date/Time */}
            <div className={cn(
              "flex gap-3 items-center",
              publishMode === 'schedule' ? "flex-wrap" : ""
            )}>
              <Button
                onClick={() => onPublishModeChange?.(publishMode === 'schedule' ? 'now' : 'schedule')}
                size="sm"
                className={cn(
                  "font-semibold transition-all duration-300 h-9",
                  publishMode === 'schedule'
                    ? "bg-palette-navy hover:bg-palette-navy/90 text-white border-2 border-palette-navy/50 flex-shrink-0"
                    : "bg-white text-gray-700 border-2 border-gray-300 hover:border-palette-gold/50 hover:bg-gray-50 flex-1"
                )}
              >
                <Clock className={cn(
                  "w-4 h-4 mr-2 transition-all",
                  publishMode === 'schedule' && "animate-pulse"
                )} />
                Pick time
              </Button>

              {/* Schedule Date & Time - shown on same row when schedule mode */}
              {publishMode === 'schedule' && (
                <>
                  <Input
                    id="scheduled-date"
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors h-9 text-sm flex-1 min-w-[140px]"
                    aria-label="Scheduled date"
                  />
                  <Input
                    id="scheduled-time"
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors h-9 text-sm flex-1 min-w-[140px]"
                    aria-label="Scheduled time"
                  />
                </>
              )}
              
              {/* Publish/Schedule Button */}
              {onPublish && !hidePublishButton && (
                <Button
                  onClick={onPublish}
                  disabled={!canPublish || isPublishing || isSubmitting}
                  size="sm"
                  className={cn(
                    "font-semibold transition-all duration-300 h-9",
                    "bg-palette-navy hover:bg-palette-navy/90 text-white",
                    (!canPublish || isPublishing || isSubmitting) && "opacity-50 cursor-not-allowed",
                    publishMode === 'schedule' ? "flex-shrink-0" : "flex-1"
                  )}
                >
                  {isPublishing || isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}
                    </>
                  ) : (
                    <>
                      {publishMode === 'now' ? (
                        <>
                          <Plus className="w-4 h-4 mr-2" />
                          Post Now
                        </>
                      ) : (
                        <>
                          <Calendar className="w-4 h-4 mr-2" />
                          Schedule Post
                        </>
                      )}
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Fallback Submit Button - Only show if onPublish is not provided */}
          {!onPublish && (
            <div className="flex justify-end pt-4 border-t border-gray-200 flex-shrink-0">
              <Button
                onClick={handleSubmit}
                disabled={!content.trim() || selectedPlatforms.length === 0 || isSubmitting}
                className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold text-sm sm:text-base"
                size="sm"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    <span className="hidden sm:inline">{publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}</span>
                    <span className="sm:hidden">{publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}</span>
                  </>
                ) : (
                  <>
                    {publishMode === 'now' ? <Plus className="h-4 w-4 mr-2" /> : <Calendar className="h-4 w-4 mr-2" />}
                    <span className="hidden sm:inline">{publishMode === 'now' ? 'Publish Now' : 'Schedule Post'}</span>
                    <span className="sm:hidden">{publishMode === 'now' ? 'Publish' : 'Schedule'}</span>
                  </>
                )}
              </Button>
            </div>
          )}
          </>
        )}
        </div>
      </div>

      {/* Mobile Preview Dialog */}
      {mobilePreviewPost && (
        <MobilePreviewDialog
          post={mobilePreviewPost}
          platform={mobilePreviewPlatform}
          account={mobilePreviewAccount}
          platformAccounts={mobilePreviewPlatformAccounts || undefined}
          open={!!mobilePreviewPost}
          onOpenChange={(open) => {
            if (!open) {
              setMobilePreviewPost(null)
              setMobilePreviewPlatform(null)
              setMobilePreviewAccount(null)
              setMobilePreviewPlatformAccounts(null)
            }
          }}
        />
      )}
    </Card>
  )
}

