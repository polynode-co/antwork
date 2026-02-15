'use client'

import React, { useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  ArrowLeft,
  CheckCircle2,
  CheckCheck,
  FileText,
  Users,
  Calendar as CalendarIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, SocialAccount, BrandDNA } from '@/types/database'
import { canEditOrDeletePost as canEditOrDeletePostUtil } from '@/lib/utils'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { MediaFile } from '@/components/ui/media-upload'
import { StorageService } from '@/services/storage-service'
import { 
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import NextImage from 'next/image'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { useCampaignSidebar } from '@/components/workspace/campaign-sidebar-provider'
import { BulkActionConfirmationDialog } from '@/components/ui/bulk-action-confirmation-dialog'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'
import { AIContentModal, ImageGenerationOptions } from '@/components/workspace/compose/ai-content-modal'
import { DatabaseService } from '@/services/database-service'
import { useActiveCampaignJob } from '@/hooks/use-active-campaign-job'
import { useCampaignPlanStatus } from '@/hooks/use-campaign-plan-status'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { useTranslations, useLocale } from 'next-intl'
import { AlertTriangle } from 'lucide-react'
import { FullCalendar, FullCalendarTranslations } from '@/components/calendar/full-calendar'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'

// Types for text suggestions
type TextChunkType = 'unchanged' | 'added' | 'removed'
type TextChunk = {
  type: TextChunkType
  text: string
  id: string
  accepted?: boolean
}

// Helper function to add spacing between chunks if needed
// Preserves paragraph breaks (newlines) and adds spaces after punctuation
// Only adds spacing if it's missing - doesn't duplicate existing spacing
function addSpacingBetweenChunks(prevText: string, nextText: string): string {
  if (!prevText || !nextText) return ''
  
  const prevEnd = prevText.trimEnd()
  const nextStart = nextText.trimStart()
  
  // Check if previous already ends with whitespace (including newlines)
  const prevEndsWithWhitespace = /\s$/.test(prevText)
  // Check if next already starts with whitespace (including newlines)
  const nextStartsWithWhitespace = /^\s/.test(nextText)
  
  // If either side already has whitespace, don't add any (to avoid duplication)
  if (prevEndsWithWhitespace || nextStartsWithWhitespace) {
    return ''
  }
  
  // If previous ends with punctuation (.!?) and next doesn't start with space, add space
  const endsWithPunctuation = /[.!?]$/.test(prevEnd)
  if (endsWithPunctuation) {
    return ' '
  }
  
  // If previous ends with a word character and next starts with a word character, add space
  if (/\w$/.test(prevEnd) && /^\w/.test(nextStart)) {
    return ' '
  }
  
  return ''
}


export default function CampaignReviewPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  const locale = useLocale()
  const t = useTranslations('campaigns.review')
  const tSidebar = useTranslations('campaigns.review.sidebar')
  const tSummary = useTranslations('campaigns.review.summary')
  const tToasts = useTranslations('campaigns.review.toasts')
  const tLoaders = useTranslations('loaders')
  const tCalendarPage = useTranslations('calendarPage')
  
  const { campaigns, scheduledPosts, refreshPosts, refreshData, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const { setSidebarProps } = useCampaignSidebar()
  
  // Check for active post generation job - block access if job is running
  const { activeJob, loading: jobLoading } = useActiveCampaignJob(campaignId)

  // Check for post generation status (for background post generation)
  const {
    postGenerationProgress,
    postGenerationError,
    isPostGenerating,
    hasPostFailed,
  } = useCampaignPlanStatus(campaignId)

  const [selectedPosts, setSelectedPosts] = React.useState<Set<string>>(new Set())
  // Track review decisions: 'approve', 'draft', or 'discard'
  const [reviewDecisions, setReviewDecisions] = React.useState<Map<string, 'approve' | 'draft' | 'discard'>>(new Map())
  const [isFinishingReview, setIsFinishingReview] = React.useState(false)
  
  // Storage key for persisting review decisions
  const storageKey = `review-decisions-${campaignId}`
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(null)
  const [editContent, setEditContent] = React.useState('')
  const [editDate, setEditDate] = React.useState('')
  const [editTime, setEditTime] = React.useState('')
  const [, setIsAutoSaving] = React.useState(false)
  const [, setIsSaved] = React.useState(false)
  const autosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const autoSaveRef = React.useRef<() => Promise<void>>(async () => {})
  const isSwitchingPostRef = React.useRef(false)
  const queuedPostSelectRef = React.useRef<string | null | undefined>(undefined)
  const lastSavedStateRef = React.useRef<string>('')
  const lastAttemptedStateRef = React.useRef<string>('')
  const [, setIsAutoSavingDecisions] = React.useState(false)
  const [, setIsDecisionsSaved] = React.useState(false)
  const decisionsAutosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const lastSavedDecisionsRef = React.useRef<string>('')
  const isUploadingMediaRef = React.useRef(false)
  const isSavingMediaRef = React.useRef(false)
  // Track content validation state from ComposeCanvas (character limits, etc.)
  const [isCurrentPostValid, setIsCurrentPostValid] = React.useState(true)
  // Cache unsaved edits per post so they survive rapid navigation (before async save completes)
  const pendingEditsRef = React.useRef<Map<string, {
    content: string
    platformTexts: Record<string, string>
    platforms: string[]
  }>>(new Map())
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [editPlatforms, setEditPlatformsState] = React.useState<string[]>([])
  // Ref to track latest platforms value immediately (avoids race condition with async state updates)
  const editPlatformsRef = React.useRef<string[]>([])
  // Wrapper that updates both state and ref
  const setEditPlatforms = React.useCallback((value: string[] | ((prev: string[]) => string[])) => {
    setEditPlatformsState(prev => {
      const newValue = typeof value === 'function' ? value(prev) : value
      editPlatformsRef.current = newValue
      return newValue
    })
  }, [])
  const [bulkActionDialog, setBulkActionDialog] = React.useState<{ open: boolean; action: 'approve' | 'discard' | 'clear'; count: number }>({ open: false, action: 'approve', count: 0 })
  // Track selected platform for viewing platform-specific text (key: postId, value: platform name)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  // Platform optimization state
  const [platformTexts, setPlatformTexts] = React.useState<Record<string, string>>({})
  const [activeTab, setActiveTab] = React.useState<string>('base')
  const [isOptimizingPlatforms] = React.useState(false)
  const removedPlatformTextsRef = React.useRef<Record<string, string>>({})

  // Handler for adding a platform tab
  const handleAddPlatformTab = React.useCallback((platformKey: string) => {
    const cachedText = removedPlatformTextsRef.current[platformKey]
    setPlatformTexts(prev => ({
      ...prev,
      [platformKey]: cachedText ?? editContent
    }))
    if (cachedText !== undefined) {
      delete removedPlatformTextsRef.current[platformKey]
    }
    setActiveTab(platformKey)
  }, [editContent])

  // Handler for removing a platform tab
  const handleRemovePlatformTab = React.useCallback((platformKey: string) => {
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
  const [showAIContentModal, setShowAIContentModal] = React.useState(false)
  const [brandDna, setBrandDna] = React.useState<BrandDNA | null>(null)
  // Preview mode state
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null) // null = calendar, string = post ID
  const [isGeneratingAI] = React.useState<Map<string, boolean>>(new Map()) // Post ID -> is generating
  const [refinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map()) // Post ID -> refinement mode
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, { original: string, refined: string, chunks: TextChunk[], platformKey?: string }>>(new Map()) // Post ID -> text suggestions with diff chunks
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('summary')
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)

  // Convert Map to serializable format to force React to track changes
  const textSuggestionsSerialized = React.useMemo(() => {
    return JSON.stringify(Array.from(textSuggestions.entries()).map(([id, data]) => ({
      id,
      chunks: data.chunks.map(c => ({ id: c.id, type: c.type, accepted: c.accepted }))
    })))
  }, [textSuggestions])

  
  const campaign = campaigns.find(c => c.id === campaignId)
  
  // Fetch brand DNA for AI modal
  React.useEffect(() => {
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


  // Helper function to match a post to a plan entry
  // Helper function to get the text to display for a post (platform-specific if available)
  const getPostText = React.useCallback((post: ScheduledPost): string => {
    const selectedValue = selectedPlatformForView.get(post.id)
    
    // If an account/platform is selected
    if (selectedValue) {
      // Check if it's an account ID or platform key
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      
      // If post has platform-specific texts, try to get the text for this platform
      if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
        if (post.platformTexts[platformKey]) {
          return post.platformTexts[platformKey]
        }
        // If selected account doesn't have platform-specific text, return base post text
        return post.content.text
      }
      // If no platform-specific texts exist, return base post text
      return post.content.text
    }
    
    // If post has platform-specific texts but no selection, return first platform's text
    if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
      const firstPlatform = Object.keys(post.platformTexts)[0]
      return post.platformTexts[firstPlatform] || post.content.text
    }
    
    // Fallback to default text
    return post.content.text
  }, [selectedPlatformForView, socialAccounts])

  // Check if review has already been completed - redirect if so (without toast)
  React.useEffect(() => {
    if (campaign && campaign.reviewCompletedAt) {
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    }
  }, [campaign, campaignId, workspaceId, router])
  
  // Redirect back to campaign page if there's an active generation job (user shouldn't be here)
  React.useEffect(() => {
    if (!jobLoading && activeJob && campaign && !campaign.reviewCompletedAt) {
      toast.info(t('errors.waitForGeneration'))
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    }
  }, [activeJob, jobLoading, campaign, campaignId, workspaceId, router, t])
  
  // Show both draft and scheduled posts (drafts are pending, scheduled are approved)
  const reviewPosts = React.useMemo(() => {
    return scheduledPosts
      .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  }, [scheduledPosts, campaignId])
  
  const draftPosts = React.useMemo(() => {
    return reviewPosts.filter(post => post.status === 'draft')
  }, [reviewPosts])

  // Memoize post IDs to use as stable dependency
  const reviewPostIds = React.useMemo(() => {
    return reviewPosts.map(post => post.id).join(',')
  }, [reviewPosts])

  // Track last processed post IDs to prevent re-initialization
  const lastProcessedPostIdsRef = React.useRef<string>('')

  // Initialize platform selection for posts with platform-specific text
  // Also persist to localStorage and restore on load
  const platformSelectionStorageKey = `platform-selection-${campaignId}`
  
  React.useEffect(() => {
    if (reviewPosts.length === 0) return
    
    // Skip if we've already processed these exact posts
    if (lastProcessedPostIdsRef.current === reviewPostIds) return
    
    // Mark these posts as processed
    lastProcessedPostIdsRef.current = reviewPostIds
    
    // Try to restore from localStorage first
    try {
      const stored = localStorage.getItem(platformSelectionStorageKey)
      if (stored) {
        const storedMap = new Map<string, string>(JSON.parse(stored))
        // Validate stored selections against current posts
        const validStoredMap = new Map<string, string>()
        storedMap.forEach((platform, postId) => {
          const post = reviewPosts.find(p => p.id === postId)
          if (post && post.platformTexts && post.platformTexts[platform]) {
            validStoredMap.set(postId, platform)
          }
        })
        
        if (validStoredMap.size > 0) {
          setSelectedPlatformForView(validStoredMap)
          return // Don't override with defaults if we have valid stored data
        }
      }
    } catch (error) {
      console.warn('Failed to restore platform selection from localStorage:', error)
    }
    
    // Set defaults for posts with platform-specific text
    setSelectedPlatformForView(prev => {
      const newMap = new Map(prev)
      let updated = false
      
      reviewPosts.forEach(post => {
        if (post.platformTexts && Object.keys(post.platformTexts).length > 0) {
          // Only set if not already set
          if (!newMap.has(post.id)) {
            const firstPlatform = Object.keys(post.platformTexts)[0]
            newMap.set(post.id, firstPlatform)
            updated = true
          }
        }
      })
      
      return updated ? newMap : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewPostIds, platformSelectionStorageKey]) // reviewPosts accessed via closure, ref prevents re-runs
  
  // Persist platform selection changes to localStorage
  React.useEffect(() => {
    if (selectedPlatformForView.size === 0) return
    
    try {
      const serialized = JSON.stringify(Array.from(selectedPlatformForView.entries()))
      localStorage.setItem(platformSelectionStorageKey, serialized)
    } catch (error) {
      console.warn('Failed to persist platform selection to localStorage:', error)
    }
  }, [selectedPlatformForView, platformSelectionStorageKey])


  // Debug: Log when refinementModes changes
  React.useEffect(() => {
    console.log('Refinement modes changed:', Array.from(refinementModes.entries()))
  }, [refinementModes])

  // Debug: Log when isGeneratingAI changes
  React.useEffect(() => {
    console.log('🔍 isGeneratingAI changed:', Array.from(isGeneratingAI.entries()))
  }, [isGeneratingAI])


  // Initialize selection to first post only when navigating to post view
  // Don't auto-select on summary/calendar views to avoid highlighting post 1
  React.useEffect(() => {
    if (currentView === 'post' && selectedPostId === null && reviewPosts.length > 0) {
      setSelectedPostId(reviewPosts[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewPostIds, currentView]) // Use stable post IDs instead of length
  
  // Calculate pending decisions count and unresolved posts
  const pendingDecisionsCount = reviewDecisions.size
  const unresolvedPosts = draftPosts.filter(post => !reviewDecisions.has(post.id))
  const allPostsResolved = draftPosts.length > 0 && unresolvedPosts.length === 0

  // Track if we've loaded initial decisions to prevent overwriting user changes
  const hasLoadedInitialDecisions = React.useRef(false)
  
  // Load saved review decisions from localStorage after posts are loaded
  React.useEffect(() => {
    // Only load once on initial mount when posts are available
    if (draftPosts.length > 0 && !hasLoadedInitialDecisions.current && reviewDecisions.size === 0) {
      try {
        const saved = localStorage.getItem(storageKey)
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, 'approve' | 'draft' | 'discard'>
          const decisionsMap = new Map<string, 'approve' | 'draft' | 'discard'>()
          // Only load decisions for posts that still exist
          const draftPostIds = new Set(draftPosts.map(p => p.id))
          Object.entries(parsed).forEach(([postId, decision]) => {
            if (draftPostIds.has(postId)) {
              decisionsMap.set(postId, decision)
            }
          })
          if (decisionsMap.size > 0) {
            setReviewDecisions(decisionsMap)
            // Initialize the saved state reference to prevent showing "saving" on load
            lastSavedDecisionsRef.current = saved
            setIsDecisionsSaved(true)
            // Clear saved indicator after a brief moment
            setTimeout(() => {
              setIsDecisionsSaved(false)
            }, 1000)
          }
          hasLoadedInitialDecisions.current = true
        }
      } catch (error) {
        console.error('Error loading saved review decisions:', error)
      }
    }
    // Reset the flag if all posts are resolved and review is complete
    if (draftPosts.length === 0) {
      hasLoadedInitialDecisions.current = false
    }
  }, [storageKey, draftPosts, reviewDecisions.size])

  // Autosave review decisions to localStorage with debouncing and visual feedback
  React.useEffect(() => {
    // Clear any existing timeout
    if (decisionsAutosaveTimeoutRef.current) {
      clearTimeout(decisionsAutosaveTimeoutRef.current)
    }

    // Serialize current decisions for comparison
    const currentDecisionsString = reviewDecisions.size > 0
      ? JSON.stringify(Object.fromEntries(reviewDecisions))
      : ''

    // Skip if nothing changed
    if (currentDecisionsString === lastSavedDecisionsRef.current) {
      return
    }

    // Set saving state
    setIsAutoSavingDecisions(true)
    setIsDecisionsSaved(false)

    // Debounce the save operation
    decisionsAutosaveTimeoutRef.current = setTimeout(() => {
      try {
        if (reviewDecisions.size > 0) {
          const serializable = Object.fromEntries(reviewDecisions)
          localStorage.setItem(storageKey, JSON.stringify(serializable))
          lastSavedDecisionsRef.current = currentDecisionsString
        } else {
          // Remove from localStorage if no decisions
          localStorage.removeItem(storageKey)
          lastSavedDecisionsRef.current = ''
        }
        
        setIsAutoSavingDecisions(false)
        setIsDecisionsSaved(true)
        
        // Clear saved indicator after 2 seconds
        setTimeout(() => {
          setIsDecisionsSaved(false)
        }, 2000)
      } catch (error) {
        console.error('Error saving review decisions:', error)
        setIsAutoSavingDecisions(false)
        setIsDecisionsSaved(false)
      }
    }, 500) // 500ms debounce

    // Cleanup function
    return () => {
      if (decisionsAutosaveTimeoutRef.current) {
        clearTimeout(decisionsAutosaveTimeoutRef.current)
      }
    }
  }, [reviewDecisions, storageKey])

  // Refresh posts on mount to get latest draft posts
  React.useEffect(() => {
    refreshPosts()
  }, [refreshPosts])

  // Track if we're loading suggestions from DB to prevent auto-save during load
  const isLoadingSuggestionsRef = React.useRef(false)
  // Track posts that have had their suggestions explicitly removed (to prevent reloading)
  const removedSuggestionsRef = React.useRef<Set<string>>(new Set())
  // Track posts that are currently applying changes to prevent useEffect from overwriting
  const applyingChangesRef = React.useRef<Set<string>>(new Set())
  // Track the saved text for posts that just had changes applied (postId -> savedText)
  const appliedChangesTextRef = React.useRef<Map<string, string>>(new Map())

  // Load text suggestions from posts when they're fetched (only if not already in state)
  React.useEffect(() => {
    isLoadingSuggestionsRef.current = true
    
    setTextSuggestions(prev => {
      const suggestionsMap = new Map(prev)
      let hasNewSuggestions = false
      
      reviewPosts.forEach(post => {
        // Check if post has textSuggestions field (from Firestore)
        const postWithSuggestions = post as ScheduledPost & { textSuggestions?: { original: string, refined: string, chunks: TextChunk[] } }
        
        // If post was marked as removed but no longer has textSuggestions in data, clear the flag
        if (removedSuggestionsRef.current.has(post.id) && !postWithSuggestions.textSuggestions) {
          removedSuggestionsRef.current.delete(post.id)
          return
        }
        
        // Skip posts that have had their suggestions explicitly removed (and still have them in data)
        if (removedSuggestionsRef.current.has(post.id)) {
          return
        }
        
        if (postWithSuggestions.textSuggestions) {
          // Only load if we don't already have suggestions for this post (preserve user changes)
          if (!suggestionsMap.has(post.id)) {
            suggestionsMap.set(post.id, postWithSuggestions.textSuggestions)
            hasNewSuggestions = true
          }
        }
      })
      
      // Only return new map if we actually have new suggestions
      return hasNewSuggestions ? suggestionsMap : prev
    })
    
    // Reset loading flag after a short delay to allow state update to complete
    setTimeout(() => {
      isLoadingSuggestionsRef.current = false
    }, 100)
  }, [reviewPosts])

  // Auto-save text suggestions when they change (debounced, but not during load)
  React.useEffect(() => {
    if (!user?.uid || textSuggestions.size === 0 || isLoadingSuggestionsRef.current) return

    const timeoutId = setTimeout(async () => {
      // Get auth token for API calls
      const token = await user.getIdToken()
      if (!token) return

      // Save each post's suggestions
      for (const [postId, suggestions] of Array.from(textSuggestions.entries())) {
        try {
          await fetch('/api/posts/update', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({
              postId,
              textSuggestions: suggestions,
              userId: user.uid
            })
          })
          // Don't call refreshPosts() here to avoid infinite loop
        } catch (error) {
          console.error(`Error auto-saving suggestions for post ${postId}:`, error)
        }
      }
    }, 1000) // Debounce by 1 second

    return () => clearTimeout(timeoutId)
  }, [textSuggestions, user])

  // Get the currently selected post
  const selectedPost = selectedPostId ? reviewPosts.find(p => p.id === selectedPostId) : null

  // Stable serialized media URLs for dependency comparison (avoids array reference changes)
  const selectedPostMediaUrlsSerialized = React.useMemo(() => {
    return (selectedPost?.content?.mediaUrls || []).join(',')
  }, [selectedPost?.content?.mediaUrls])

  // Create stable dependency for review decisions
  // Convert Map to serializable format for stable comparison
  const reviewDecisionsSerialized = React.useMemo(() => {
    return JSON.stringify(Array.from(reviewDecisions.entries()).sort())
  }, [reviewDecisions])

  // Use the utility function to check if a post can be edited or deleted
  const canEditOrDeletePost = React.useCallback((post: ScheduledPost): boolean => {
    return canEditOrDeletePostUtil(post)
  }, [])

  // Build editable text from chunks (unchanged + all added chunks, excluding removed)
  // This is what should be displayed and editable in the textarea
  const buildEditableText = React.useCallback((postId: string) => {
    const suggestions = textSuggestions.get(postId)
    if (!suggestions) return null

    // Rebuild text from chunks, including all added chunks (both accepted and pending)
    // This matches what's displayed visually (proposed + accepted + unchanged, but not removed)
    // Chunks already include delimiters (spacing/newlines), so we just concatenate them
    let editableText = ''
    for (let i = 0; i < suggestions.chunks.length; i++) {
      const chunk = suggestions.chunks[i]
      if (chunk.type === 'unchanged') {
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && editableText && !/\s$/.test(editableText) && !/^\s/.test(chunk.text)) {
          editableText += addSpacingBetweenChunks(editableText, chunk.text)
        }
        editableText += chunk.text
      } else if (chunk.type === 'added') {
        // Include all added chunks (both accepted and pending) - this is what user sees and edits
        // Only add spacing if there's a gap (no whitespace on either side)
        if (i > 0 && editableText && !/\s$/.test(editableText) && !/^\s/.test(chunk.text)) {
          editableText += addSpacingBetweenChunks(editableText, chunk.text)
        }
        editableText += chunk.text
      }
      // Removed chunks are always excluded - they're shown visually but not editable
    }
    return editableText
  }, [textSuggestions])

  // Helper function to check if image media is present
  const hasImageMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    const hasImages = keptUrls.some(url => {
      // Extract path before query parameters for Firebase Storage URLs
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      // Also check if URL contains image extension anywhere (for Firebase Storage URLs)
      const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?|$)/i.test(url)
      return type === 'image' || type === 'gif' || hasImageExtension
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

  // Autosave function with debouncing
  const autoSave = React.useCallback(async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    // Get auth token for API calls
    const token = await user.getIdToken()
    if (!token) return

    // Create a state snapshot for comparison
    // Note: keptMediaUrls order matters, so don't sort it
    // Use ref for platforms to get latest value (avoids race condition with async state updates)
    const currentState = JSON.stringify({
      content: editContent,
      date: editDate,
      time: editTime,
      platforms: [...editPlatformsRef.current].sort(),
      keptMediaUrls: keptMediaUrls, // Preserve order for media URLs
      newMediaFilesCount: newMediaFiles.length,
      platformTexts: platformTexts
    })

    // Skip if nothing changed (successfully saved)
    if (currentState === lastSavedStateRef.current) {
      return
    }

    // Skip if we already attempted to save this exact state and it failed
    // This prevents infinite loops on validation errors
    if (currentState === lastAttemptedStateRef.current) {
      return
    }

    // Track that we're attempting to save this state
    lastAttemptedStateRef.current = currentState

    // Track that we're saving (including media changes)
    const hasMediaChanges = newMediaFiles.length > 0 || 
      JSON.stringify(keptMediaUrls) !== JSON.stringify((editingPost.content.mediaUrls || []))
    if (hasMediaChanges) {
      isSavingMediaRef.current = true
    }

    setIsAutoSaving(true)
    try {
      // Validate character limit
      if (editContent.length > 3000) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }
      
      // Validate at least one platform is selected
      if (editPlatformsRef.current.length === 0) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }

      // Validate platforms that require media have media attached
      const allMediaUrls = [...keptMediaUrls]
      const allMediaFiles = [...newMediaFiles]

      for (const platformOrId of editPlatformsRef.current) {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        if (!account) continue
        
        const validation = canSelectPlatform(account.platform, allMediaUrls, allMediaFiles)
        if (!validation.canSelect) {
          // Don't show error toast for autosave, just skip
          setIsAutoSaving(false)
          return
        }
      }
      
      // Combine date and time
      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      
      if (scheduledDateTime <= new Date()) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }

      // Upload new media files if any
      let newMediaUrls: string[] = []
      
      if (newMediaFiles.length > 0) {
        isUploadingMediaRef.current = true
        try {
          const uploadPromises = newMediaFiles.map(async (mediaFile) => {
            const url = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
            
            // Determine file type
            let fileType: 'image' | 'video' | 'other' = 'other'
            if (mediaFile.file.type.startsWith('image/')) {
              fileType = 'image'
            } else if (mediaFile.file.type.startsWith('video/')) {
              fileType = 'video'
            }
            
            // Save metadata to Firestore media collection
            const mediaToken = await user.getIdToken()
            await fetch(`/api/workspace/${workspaceId}/media`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${mediaToken}`,
              },
              body: JSON.stringify({
                url,
                name: mediaFile.file.name,
                type: fileType,
                size: mediaFile.file.size,
                userId: user.uid,
                tags: ['campaign-review']
              })
            })
            
            return url
          })
          newMediaUrls = await Promise.all(uploadPromises)
          
          // Clean up preview URLs before clearing newMediaFiles
          newMediaFiles.forEach(file => {
            if (file.preview) {
              URL.revokeObjectURL(file.preview)
            }
          })
          setNewMediaFiles([])
          
          // Log for debugging
          console.log('Uploaded media files:', newMediaUrls.length)
        } catch (error) {
          console.error('Error uploading media files:', error)
          isUploadingMediaRef.current = false
          setIsAutoSaving(false)
          return
        } finally {
          isUploadingMediaRef.current = false
        }
      }
      
      // Calculate final media URLs by combining current keptMediaUrls with newly uploaded URLs
      // Use the current keptMediaUrls from closure, which should be up-to-date since
      // it's in the dependency array and autoSave is recreated when it changes
      const finalKeptMediaUrls = [...keptMediaUrls, ...newMediaUrls]
      
      // Update state with final URLs before making API call
      // This ensures the state is consistent when refreshPosts() is called
      setKeptMediaUrls(finalKeptMediaUrls)
      
      // Use final media URLs (includes newly uploaded if any)
      const mediaUrls = finalKeptMediaUrls

      // Build content object - always include mediaUrls array (even if empty)
      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: mediaUrls // Always include mediaUrls array
      }

      // Save platform-specific texts from the current state
      // The platformTexts state is the source of truth (synced from ComposeCanvas via onPlatformTextsChange)
      // Base content is saved separately as content.text above
      // Always use the current platformTexts state - if user removed all tabs, save empty object
      // to clear platform texts from the post
      const hasPlatformTextsState = Object.keys(platformTexts).length > 0
      const hasPlatformTextsOnPost = editingPost.platformTexts && Object.keys(editingPost.platformTexts).length > 0

      // If state has platform texts, save them; if post had texts but state is empty, explicitly clear them
      const platformTextsToSave: Record<string, string> | undefined = hasPlatformTextsState
        ? { ...platformTexts }
        : hasPlatformTextsOnPost
          ? {} // Explicitly save empty object to clear platform texts
          : undefined

      // Log content to verify mediaUrls are included
      console.log('Saving post with mediaUrls:', mediaUrls.length, 'Content mediaUrls:', content.mediaUrls?.length || 0, 'URLs:', content.mediaUrls)

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatformsRef.current,
          platformTexts: platformTextsToSave,
          userId: user.uid
        })
      })

      if (response.ok) {
        // Update last saved state
        // Note: keptMediaUrls order matters, so don't sort it
        const savedState = JSON.stringify({
          content: editContent,
          date: editDate,
          time: editTime,
          platforms: [...editPlatformsRef.current].sort(),
          keptMediaUrls: finalKeptMediaUrls, // Preserve order for media URLs
          newMediaFilesCount: 0,
          platformTexts: platformTexts
        })
        lastSavedStateRef.current = savedState
        // Also update lastAttemptedStateRef to match, so we don't retry unnecessarily
        lastAttemptedStateRef.current = savedState

        // Ensure keptMediaUrls state is updated before refreshing to prevent race condition
        // This ensures the effect doesn't reset keptMediaUrls to old values
        setKeptMediaUrls(finalKeptMediaUrls)

        await refreshPosts()

        // Do NOT delete pendingEditsRef here. The cache is always set with the
        // latest state when navigating away from a post (auto-init effect) and
        // is naturally overwritten on re-entry. Deleting it here races with the
        // auto-init effect: a debounced autoSave completing asynchronously can
        // wipe a cache entry that was just written during navigation, causing
        // stale DB data (e.g. a re-added deselected platform) to be used instead.

        // Clear upload and save flags after successful save and refresh
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false

        setIsSaved(true)
      } else {
        const data = await response.json()
        console.error('Autosave failed:', data.error)
        // For validation errors (400), keep lastAttemptedStateRef.current set to prevent infinite loops
        // The state comparison will skip autosave if currentState === lastAttemptedStateRef.current
        // If user fixes the validation error, the state will change and autosave will retry
        setIsSaved(false)
        // Clear upload and save flags on failure
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
      }
    } catch (error) {
      console.error('Error autosaving post:', error)
      setIsSaved(false)
      // Clear upload and save flags on error
      isUploadingMediaRef.current = false
      isSavingMediaRef.current = false
    } finally {
      setIsAutoSaving(false)
    }
  }, [editingPost, editContent, editDate, editTime, keptMediaUrls, newMediaFiles, user, workspaceId, refreshPosts, socialAccounts, canSelectPlatform, platformTexts])

  // Keep autoSave ref current to avoid stale closures when flushing from other effects
  React.useEffect(() => {
    autoSaveRef.current = autoSave
  }, [autoSave])

  // Autosave effect with debouncing
  React.useEffect(() => {
    if (!editingPost) {
      lastSavedStateRef.current = ''
      lastAttemptedStateRef.current = ''
      setIsSaved(false)
      return
    }

    // Clear saved state when content changes (user is editing)
    setIsSaved(false)

    // Clear existing timeout
    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current)
    }

    // Set new timeout for autosave (1 second debounce)
    autosaveTimeoutRef.current = setTimeout(() => {
      autoSave()
    }, 1000)

    // Cleanup
    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
    }
  }, [editingPost, editContent, editDate, editTime, editPlatforms, keptMediaUrls, newMediaFiles.length, autoSave])

  // Auto-initialize editing when a post is selected
  React.useEffect(() => {
    // Clear editing if current editing post has a decision
    if (editingPost && reviewDecisions.has(editingPost.id)) {
      setEditingPost(null)
      return
    }
    
    if (selectedPost && canEditOrDeletePost(selectedPost)) {
      // Check if post has a review decision - if so, don't allow editing
      const hasDecision = reviewDecisions.has(selectedPost.id)
      
      if (hasDecision) {
        // Don't initialize editing if post has a decision
        // But clear editingPost if it's a different post to prevent autosave
        // from saving this post's content into the previous post
        if (editingPost && editingPost.id !== selectedPost.id) {
          setEditingPost(null)
        }
        // Update platform state from the resolved post so ComposeCanvas
        // displays the correct platform texts (not stale ones from the previous post)
        setPlatformTexts(selectedPost.platformTexts || {})
        const hasOptimization = selectedPost.platformTexts && Object.keys(selectedPost.platformTexts).length > 0
        if (hasOptimization && selectedPost.platformTexts) {
          const firstPlatform = Object.keys(selectedPost.platformTexts)[0]
          setActiveTab(firstPlatform || 'base')
        } else {
          setActiveTab('base')
        }
        return
      }
      
      // Only initialize if not already editing this post
      if (editingPost?.id !== selectedPost.id) {
        // Cache current edits before switching so they survive if the user navigates back
        // before the async save completes
        if (editingPost) {
          pendingEditsRef.current.set(editingPost.id, {
            content: editContent,
            platformTexts: { ...platformTexts },
            platforms: [...editPlatformsRef.current]  // Use ref to get latest value (avoids race condition)
          })
          // Flush pending autosave for the previous post
          if (autosaveTimeoutRef.current) {
            clearTimeout(autosaveTimeoutRef.current)
            autosaveTimeoutRef.current = null
          }
          autoSaveRef.current()
        }

        setEditingPost(selectedPost)

        // Always initialize platform selection to first social account when navigating to a post
        // Reset to first account whenever we navigate to a different post
        // Find the first active account from the post's platforms
        let firstAccount: SocialAccount | null = null

        // Try to find first account by ID first
        for (const platformOrId of selectedPost.platforms) {
          const accountById = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive)
          if (accountById) {
            firstAccount = accountById
            break
          }
        }

        // If no account found by ID, try to find by platform name
        if (!firstAccount) {
          for (const platformOrId of selectedPost.platforms) {
            const accountsForPlatform = socialAccounts.filter(acc => acc.platform === platformOrId && acc.isActive)
            if (accountsForPlatform.length > 0) {
              firstAccount = accountsForPlatform[0]
              break
            }
          }
        }

        // Set the first account as selected, or first platform if no accounts found
        const defaultSelection = firstAccount?.id || selectedPost.platforms[0] || null
        if (defaultSelection) {
          setSelectedPlatformForView(prev => {
            // Return same reference if already set to same value - prevents infinite loops
            if (prev.get(selectedPost.id) === defaultSelection) {
              return prev
            }
            const newMap = new Map(prev)
            newMap.set(selectedPost.id, defaultSelection)
            return newMap
          })
        }

        // Check if we have cached edits for this post (user navigated back before save completed)
        const cachedEdits = pendingEditsRef.current.get(selectedPost.id)

        if (cachedEdits) {
          // Restore from cache — these are the user's most recent unsaved edits
          setEditContent(cachedEdits.content)
          setPlatformTexts(cachedEdits.platformTexts)
          setEditPlatforms(cachedEdits.platforms)
          // Set activeTab based on cached platformTexts
          if (Object.keys(cachedEdits.platformTexts).length > 0) {
            const firstPlatform = Object.keys(cachedEdits.platformTexts)[0]
            setActiveTab(firstPlatform || 'base')
          } else {
            setActiveTab('base')
          }
        } else {
          // No cache — initialize from DB data
          // Check if there are text suggestions - if so, use editable text (includes proposed changes)
          // Otherwise use platform-specific text if available, or default text
          // But don't overwrite if we're currently applying changes to this post
          if (!applyingChangesRef.current.has(selectedPost.id)) {
            const editableText = buildEditableText(selectedPost.id)
            const postText = getPostText(selectedPost)
            // If we just applied changes, use the saved text instead
            const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
            const textToSet = appliedText || editableText || postText
            setEditContent(textToSet)
          }

          // Initialize platform optimization state from the selected post
          setPlatformTexts(selectedPost.platformTexts || {})
          const hasOptimization = selectedPost.platformTexts && Object.keys(selectedPost.platformTexts).length > 0
          if (hasOptimization && selectedPost.platformTexts) {
            const firstPlatform = Object.keys(selectedPost.platformTexts)[0]
            setActiveTab(firstPlatform || 'base')
          } else {
            setActiveTab('base')
          }
        }

        setKeptMediaUrls(selectedPost.content.mediaUrls || [])
        setNewMediaFiles([])
        setIsSaved(false)

        // Only initialize platforms from DB if we didn't restore from cache
        if (!cachedEdits) {
          // Normalize platforms: convert platform names to account IDs
          const normalizedPlatforms: string[] = []
          const accountIdSet = new Set<string>()

          selectedPost.platforms.forEach(platformOrId => {
            const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
            if (accountById) {
              if (!accountIdSet.has(accountById.id)) {
                normalizedPlatforms.push(accountById.id)
                accountIdSet.add(accountById.id)
              }
            } else {
              const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
              accountsForPlatform.forEach(account => {
                if (!accountIdSet.has(account.id)) {
                  normalizedPlatforms.push(account.id)
                  accountIdSet.add(account.id)
                }
              })
            }
          })

          setEditPlatforms(normalizedPlatforms)
        }

        const date = new Date(selectedPost.scheduledFor)
        // Format date in local timezone to avoid timezone issues
        const year = date.getFullYear()
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const day = String(date.getDate()).padStart(2, '0')
        const dateStr = `${year}-${month}-${day}`
        const timeStr = date.toTimeString().slice(0, 5)

        setEditDate(dateStr)
        setEditTime(timeStr)
      } else if (editingPost?.id === selectedPost.id) {
        // Same post ID but data might have changed (e.g., after autosave refresh)
        // Only update if mediaUrls actually changed to prevent unnecessary re-renders
        // This helps preserve image prerender state
        // Note: Compare arrays preserving order to detect reordering
        const currentMediaUrls = keptMediaUrls.join(',')
        const refreshedMediaUrls = (selectedPost.content.mediaUrls || []).join(',')

        // Only sync if URLs changed (including order changes) and no local uploads are pending
        // Don't reset if we have more URLs locally (indicating we just uploaded new files)
        // Don't reset if we're currently uploading or saving media
        const refreshedUrlsArray = (selectedPost.content.mediaUrls || [])
        const hasMoreLocalUrls = keptMediaUrls.length > refreshedUrlsArray.length
        
        if (currentMediaUrls !== refreshedMediaUrls && newMediaFiles.length === 0 && !hasMoreLocalUrls && !isUploadingMediaRef.current && !isSavingMediaRef.current) {
          // Update keptMediaUrls without updating editingPost to minimize re-renders
          // Only update editingPost if other fields changed significantly
          setKeptMediaUrls(selectedPost.content.mediaUrls || [])
          
          // Only update editingPost if content text changed (not just mediaUrls)
          // But don't overwrite if we're currently applying changes to this post
          if (!applyingChangesRef.current.has(selectedPost.id)) {
            const postText = getPostText(selectedPost)
            // If we just applied changes, use the saved text instead of the post text
            // This prevents the useEffect from overwriting our applied changes
            const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
            
            // Always prefer applied text if it exists, even if it matches postText
            // This ensures we don't lose applied changes during the transition
            if (appliedText) {
              // We have saved text from applied changes, use it
              if (editContent !== appliedText) {
                setEditingPost(selectedPost)
                setEditContent(appliedText)
              }
              // Don't clear appliedText here - let it be cleared after sync completes
            } else {
              // No applied text, use post text as normal
              const textToCompare = postText
              if (editContent !== textToCompare) {
                setEditingPost(selectedPost)
                setEditContent(textToCompare)
              }
            }
          } else {
            // We're applying changes, ensure editContent matches saved text
            const appliedText = appliedChangesTextRef.current.get(selectedPost.id)
            if (appliedText && editContent !== appliedText) {
              setEditContent(appliedText)
            }
          }
        }
      }
    } else if (!selectedPost) {
      // Clear editing when no post is selected
      setEditingPost(null)
      setIsSaved(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPost?.id, selectedPostMediaUrlsSerialized, socialAccounts.length, reviewDecisionsSerialized])


  // Sync editContent when text suggestions are first loaded for the current editing post
  // Accept/discard handlers handle syncing after chunk updates
  React.useEffect(() => {
    if (!editingPost) return
    
    const editableText = buildEditableText(editingPost.id)
    if (editableText !== null && editableText !== '') {
      const originalText = getPostText(editingPost)
      // Only sync if editContent matches original (suggestions just loaded)
      // This ensures we don't overwrite user edits or interfere with accept/discard operations
      if (editContent === originalText) {
        setEditContent(editableText)
      }
    }
  }, [editingPost?.id, textSuggestionsSerialized, buildEditableText]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync editContent when platform selection changes for viewing platform-specific text
  // Serialize the selected value for this post to avoid Map reference comparison issues
  const selectedPlatformValue = editingPost?.id ? selectedPlatformForView.get(editingPost.id) : undefined
  React.useEffect(() => {
    if (!editingPost || !editingPost.platformTexts || !selectedPlatformValue) return

    // Check if it's an account ID or platform key
    const account = socialAccounts.find(acc => acc.id === selectedPlatformValue)
    const platformKey = account ? account.platform.toLowerCase() : selectedPlatformValue.toLowerCase()
    if (editingPost.platformTexts[platformKey]) {
      const platformText = editingPost.platformTexts[platformKey]

      // Always update to platform-specific text when platform selection changes
      // This allows users to switch between platform texts while editing
      setEditContent(platformText)
    }
  }, [selectedPlatformValue, editingPost?.id, socialAccounts.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sync editContent after applying changes and refresh completes
  // This ensures the textarea shows the correct text from the refreshed post
  React.useEffect(() => {
    if (!editingPost) return
    
    // Check if we just applied changes to this post
    const appliedText = appliedChangesTextRef.current.get(editingPost.id)
    if (appliedText && !applyingChangesRef.current.has(editingPost.id)) {
      // Changes have been applied and flag cleared, sync with refreshed post
      const refreshedPost = reviewPosts.find(p => p.id === editingPost.id)
      if (refreshedPost) {
        const refreshedText = getPostText(refreshedPost)
        // Update to match the refreshed post text
        setEditingPost(refreshedPost)
        setEditContent(refreshedText)
        // Clear the stored text
        appliedChangesTextRef.current.delete(editingPost.id)
      }
    }
  }, [reviewPosts, editingPost?.id, getPostText]) // eslint-disable-line react-hooks/exhaustive-deps

  // Check if a post has a review decision
  const getPostReviewDecision = (postId: string): 'approve' | 'draft' | 'discard' | null => {
    return reviewDecisions.get(postId) || null
  }
  
  // Helper function to find the next undecided post
  const findNextUndecidedPost = React.useCallback((currentPostId: string, decisions: Map<string, 'approve' | 'draft' | 'discard'>): string | null => {
    // Find current post index
    const currentIndex = reviewPosts.findIndex(p => p.id === currentPostId)
    if (currentIndex === -1) return null
    
    // Look for next undecided post starting from current index + 1
    for (let i = currentIndex + 1; i < reviewPosts.length; i++) {
      const post = reviewPosts[i]
      if (!decisions.has(post.id)) {
        return post.id
      }
    }
    
    // If no undecided post found after current, look from the beginning
    for (let i = 0; i < currentIndex; i++) {
      const post = reviewPosts[i]
      if (!decisions.has(post.id)) {
        return post.id
      }
    }
    
    // No undecided posts found
    return null
  }, [reviewPosts])

  const handleMarkPostForApproval = (postId: string) => {
    // Prevent approval if the current post has validation errors (e.g. character limit exceeded)
    if (!isCurrentPostValid) {
      toast.error(tToasts('validationErrors'))
      return
    }

    // Trigger a synchronous save of any pending edits before clearing editing state
    // This prevents losing unsaved platform text edits
    if (editingPost?.id === postId) {
      // Cancel any pending autosave timeout
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
      // Trigger immediate save
      autoSave()
    }

    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'approve')
    setReviewDecisions(newDecisions)

    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
    
    // Navigate to next undecided post
    const nextPostId = findNextUndecidedPost(postId, newDecisions)
    if (nextPostId) {
      setSelectedPostId(nextPostId)
      setCurrentView('post')
    } else {
      // No more undecided posts, navigate to summary view
      setSelectedPostId(null)
      setCurrentView('summary')
    }
  }

  const handleMarkPostAsDraft = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'draft')
    setReviewDecisions(newDecisions)
    
    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
    
    // Navigate to next undecided post
    const nextPostId = findNextUndecidedPost(postId, newDecisions)
    if (nextPostId) {
      setSelectedPostId(nextPostId)
      setCurrentView('post')
    } else {
      // No more undecided posts, navigate to summary view
      setSelectedPostId(null)
      setCurrentView('summary')
    }
  }

  const handleMarkPostForDiscard = (postId: string) => {
    // Clear editing if this post is being edited
    if (editingPost?.id === postId) {
      setEditingPost(null)
    }
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
    
    // Mark as discarded in review decisions
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'discard')
    setReviewDecisions(newDecisions)
    
    // Navigate to next undecided post
    const nextPostId = findNextUndecidedPost(postId, newDecisions)
    if (nextPostId) {
      setSelectedPostId(nextPostId)
      setCurrentView('post')
    } else {
      // No more undecided posts, navigate to summary view
      setSelectedPostId(null)
      setCurrentView('summary')
    }
    
    toast.success(tToasts('postDiscarded'))
  }

  const handleClearDecision = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.delete(postId)
    setReviewDecisions(newDecisions)
  }

  // Bulk operations
  const handleApproveAll = useCallback(() => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    if (pendingPosts.length === 0) {
      toast.info(tToasts('noPendingToApprove'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'approve', count: pendingPosts.length })
  }, [reviewPosts, reviewDecisions, tToasts])

  const confirmApproveAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    
    const newDecisions = new Map(reviewDecisions)
    pendingPosts.forEach(post => {
      newDecisions.set(post.id, 'approve')
    })
    setReviewDecisions(newDecisions)
    
    // Clear selected post if it was approved
    if (selectedPostId && pendingPosts.some(p => p.id === selectedPostId)) {
      setSelectedPostId(null)
    }
    
    toast.success(pendingPosts.length === 1 ? tToasts('approved', { count: pendingPosts.length }) : tToasts('approvedPlural', { count: pendingPosts.length }))
    setBulkActionDialog({ open: false, action: 'approve', count: 0 })
    
    // Redirect to summary view
    setCurrentView('summary')
  }

  const handleDiscardAll = useCallback(() => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))
    if (pendingPosts.length === 0) {
      toast.info(tToasts('noPendingToDiscard'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'discard', count: pendingPosts.length })
  }, [reviewPosts, reviewDecisions, tToasts])

  const confirmDiscardAll = () => {
    const pendingPosts = reviewPosts.filter(post => !reviewDecisions.has(post.id))

    // Clear editing if current post is being discarded
    if (editingPost && pendingPosts.some(p => p.id === editingPost.id)) {
      setEditingPost(null)
    }
    
    // Keep the selected post visible even if it's being discarded
    // Don't navigate away - the post will remain visible with the discarded indicator
    
    // Remove from selected posts
    const newSelected = new Set(selectedPosts)
    pendingPosts.forEach(post => newSelected.delete(post.id))
    setSelectedPosts(newSelected)
    
    // Mark all pending posts as discarded
    const newDecisions = new Map(reviewDecisions)
    pendingPosts.forEach(post => {
      newDecisions.set(post.id, 'discard')
    })
    setReviewDecisions(newDecisions)
    
    toast.success(pendingPosts.length === 1 ? tToasts('discarded', { count: pendingPosts.length }) : tToasts('discardedPlural', { count: pendingPosts.length }))
    setBulkActionDialog({ open: false, action: 'discard', count: 0 })
    
    // Redirect to summary view
    setCurrentView('summary')
  }

  const handleClearAll = useCallback(() => {
    const postsWithDecisions = reviewPosts.filter(post => reviewDecisions.has(post.id))
    
    if (postsWithDecisions.length === 0) {
      toast.info(tToasts('noPostsToClear'))
      return
    }
    
    setBulkActionDialog({ open: true, action: 'clear', count: postsWithDecisions.length })
  }, [reviewPosts, reviewDecisions, tToasts])

  const confirmClearAll = () => {
    const postsWithDecisions = reviewPosts.filter(post => reviewDecisions.has(post.id))
    
    // Clear all decisions
    const newDecisions = new Map<string, 'approve' | 'draft' | 'discard'>()
    setReviewDecisions(newDecisions)
    
    // Clear selected post if it had a decision
    if (selectedPostId && postsWithDecisions.some(p => p.id === selectedPostId)) {
      // Keep the post selected, just clear its decision
    }
    
    toast.success(postsWithDecisions.length === 1 ? tToasts('cleared', { count: postsWithDecisions.length }) : tToasts('clearedPlural', { count: postsWithDecisions.length }))
    setBulkActionDialog({ open: false, action: 'clear', count: 0 })
  }

  // Calculate pending posts count
  const pendingPostsCount = React.useMemo(() => {
    return reviewPosts.filter(post => !reviewDecisions.has(post.id)).length
  }, [reviewPosts, reviewDecisions])

  // Calculate posts with decisions count (for Clear All button)
  const postsWithDecisionsCount = React.useMemo(() => {
    return reviewPosts.filter(post => reviewDecisions.has(post.id)).length
  }, [reviewPosts, reviewDecisions])

  // Calculate total publications (sum of platforms across all posts)
  const totalPublications = React.useMemo(() => {
    return reviewPosts.reduce((total, post) => {
      return total + (post.platforms?.length || 0)
    }, 0)
  }, [reviewPosts])

  // Calculate metrics for summary scorecards
  const summaryMetrics = React.useMemo(() => {
    const totalPosts = reviewPosts.length
    const approvedPosts = reviewPosts.filter(post => reviewDecisions.get(post.id) === 'approve' || post.status === 'scheduled').length
    const draftPostsCount = draftPosts.length
    const discardedPosts = reviewPosts.filter(post => reviewDecisions.get(post.id) === 'discard').length
    const keptAsDraftPosts = reviewPosts.filter(post => reviewDecisions.get(post.id) === 'draft').length
    const pendingReview = reviewPosts.filter(post => !reviewDecisions.has(post.id) && post.status === 'draft').length
    // Reviewed posts includes approved, discarded, AND kept as draft (any post with a decision made)
    const reviewedPosts = approvedPosts + discardedPosts + keptAsDraftPosts
    
    // Platform distribution
    const platformCounts = new Map<string, number>()
    reviewPosts.forEach(post => {
      post.platforms?.forEach(platformOrId => {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        const platformName = account?.platform || platformOrId
        platformCounts.set(platformName, (platformCounts.get(platformName) || 0) + 1)
      })
    })
    
    // Date range
    const dates = reviewPosts.map(post => post.scheduledFor.getTime())
    const minDate = dates.length > 0 ? new Date(Math.min(...dates)) : null
    const maxDate = dates.length > 0 ? new Date(Math.max(...dates)) : null
    
    // Calculate days span
    const daysSpan = minDate && maxDate 
      ? Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
      : 0
    
    // Posts with media
    const postsWithMedia = reviewPosts.filter(post => post.content?.mediaUrls && post.content.mediaUrls.length > 0).length
    const postsWithoutMedia = totalPosts - postsWithMedia
    
    // Average posts per day
    const avgPostsPerDay = daysSpan > 0 ? (totalPosts / daysSpan).toFixed(1) : '0'
    
    // Average characters per post
    const totalCharacters = reviewPosts.reduce((sum, post) => sum + (post.content?.text?.length || 0), 0)
    const avgCharactersPerPost = totalPosts > 0 ? Math.round(totalCharacters / totalPosts) : 0
    
    // Posts by status breakdown
    const scheduledPostsCount = reviewPosts.filter(post => post.status === 'scheduled').length
    
    // Total publications (sum of platforms across all posts)
    const totalPublications = reviewPosts.reduce((sum, post) => sum + (post.platforms?.length || 0), 0)

    // Content type breakdown: themes, goals, voices
    const themeCounts = new Map<string, number>()
    const goalCounts = new Map<string, number>()
    reviewPosts.forEach(post => {
      if (post.theme) themeCounts.set(post.theme, (themeCounts.get(post.theme) || 0) + 1)
      if (post.goal) goalCounts.set(post.goal, (goalCounts.get(post.goal) || 0) + 1)
    })

    // Media type breakdown
    const postsWithVideo = reviewPosts.filter(post =>
      post.content?.mediaUrls?.some(url => /\.(mp4|mov|avi|webm)/i.test(url))
    ).length
    const postsWithImages = reviewPosts.filter(post =>
      post.content?.mediaUrls?.some(url => /\.(jpg|jpeg|png|gif|webp|svg)/i.test(url)) &&
      !post.content?.mediaUrls?.some(url => /\.(mp4|mov|avi|webm)/i.test(url))
    ).length
    const textOnlyPosts = totalPosts - postsWithMedia

    return {
      totalPosts,
      approvedPosts,
      draftPostsCount,
      discardedPosts,
      pendingReview,
      reviewedPosts,
      scheduledPostsCount,
      platformCounts: Array.from(platformCounts.entries()).map(([platform, count]) => ({ platform, count })),
      dateRange: { minDate, maxDate, daysSpan },
      postsWithMedia,
      postsWithoutMedia,
      avgPostsPerDay,
      avgCharactersPerPost,
      totalPublications,
      themes: Array.from(themeCounts.entries()).map(([theme, count]) => ({ theme, count })).sort((a, b) => b.count - a.count),
      goals: Array.from(goalCounts.entries()).map(([goal, count]) => ({ goal, count })).sort((a, b) => b.count - a.count),
      postsWithVideo,
      postsWithImages,
      textOnlyPosts,
      // Completion rate includes both approved AND discarded posts (any reviewed post)
      completionRate: totalPosts > 0 ? Math.round((reviewedPosts / totalPosts) * 100) : 0
    }
  }, [reviewPosts, reviewDecisions, draftPosts.length, socialAccounts])

  // Add empty draft post
  const handleAddPost = useCallback(async () => {
    if (!user || !campaign) return

    // Get auth token for API call
    const token = await user.getIdToken()
    if (!token) return

    try {
      // Calculate date to add post at the end of the list
      // Use the last post's date + 1 day, or campaign end date + 1 day, or tomorrow
      let defaultDate: Date
      if (reviewPosts.length > 0) {
        // Get the last post's date and add 1 day
        const lastPost = reviewPosts[reviewPosts.length - 1]
        defaultDate = new Date(lastPost.scheduledFor)
        defaultDate.setDate(defaultDate.getDate() + 1)
        defaultDate.setHours(9, 0, 0, 0)
      } else if (campaign.endDate) {
        // Use campaign end date + 1 day
        defaultDate = new Date(campaign.endDate)
        defaultDate.setDate(defaultDate.getDate() + 1)
        defaultDate.setHours(9, 0, 0, 0)
      } else {
        // Fallback to tomorrow
        defaultDate = new Date(Date.now() + 24 * 60 * 60 * 1000)
        defaultDate.setHours(9, 0, 0, 0)
      }

      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          campaignId,
          content: { text: '' },
          scheduledFor: defaultDate.toISOString(),
          platforms: [], // No platforms selected
          status: 'draft',
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        toast.error(errorData.error || tToasts('createPostError'))
        return
      }

      const data = await response.json()
      
      // Refresh posts to show the new post in the sidebar
      await refreshPosts()
      
      // Select the newly created post
      setSelectedPostId(data.postId)
      
      toast.success(tToasts('postAdded'))
    } catch (error) {
      console.error('Error adding post:', error)
      toast.error(tToasts('addPostError'))
    }
  }, [user, campaign, reviewPosts, workspaceId, campaignId, setSelectedPostId, refreshPosts, tToasts])

  // Delete a post from the campaign
  const handleDeletePost = useCallback(async (postId: string) => {
    if (!user) return

    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ postId, userId: user.uid }),
      })

      if (!response.ok) {
        toast.error(tToasts('deletePostError'))
        return
      }

      // If deleted post was selected, clear selection
      if (selectedPostId === postId) {
        setSelectedPostId(null)
        setCurrentView('summary')
      }

      // Remove any review decision for this post
      setReviewDecisions(prev => {
        const next = new Map(prev)
        next.delete(postId)
        return next
      })

      await refreshPosts()
      toast.success(tToasts('postDeleted'))
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(tToasts('deletePostError'))
    }
  }, [user, selectedPostId, setSelectedPostId, refreshPosts, tToasts])


  // Helper function to check if two posts have similar content
  const arePostsSimilar = (post1: ScheduledPost, post2: ScheduledPost): boolean => {
    const text1 = (post1.content?.text || '').trim().toLowerCase()
    const text2 = (post2.content?.text || '').trim().toLowerCase()
    
    // If both are empty, consider them similar
    if (!text1 && !text2) return true
    
    // If one is empty and the other isn't, they're not similar
    if (!text1 || !text2) return false
    
    // Calculate similarity using simple word overlap
    const words1 = new Set(text1.split(/\s+/).filter(w => w.length > 2))
    const words2 = new Set(text2.split(/\s+/).filter(w => w.length > 2))
    
    if (words1.size === 0 || words2.size === 0) return false
    
    // Count overlapping words
    let overlap = 0
    words1.forEach(word => {
      if (words2.has(word)) overlap++
    })
    
    // Consider similar if more than 70% of words overlap
    const similarity = overlap / Math.min(words1.size, words2.size)
    return similarity > 0.7
  }

  const handleFinishReview = async () => {
    if (reviewDecisions.size === 0) {
      toast.error(tToasts('noDecisions'))
      return
    }

    // Get auth token for API calls
    const deleteToken = await user?.getIdToken()

    // Auto-discard similar posts for approved posts that don't have discarded counterparts
    const autoDiscardedPosts = new Set<string>()
    
    // For each approved post, find similar posts without decisions and delete them
    const deletePromises: Promise<void>[] = []
    
    reviewDecisions.forEach((decision, approvedPostId) => {
      if (decision === 'approve') {
        const approvedPost = reviewPosts.find(p => p.id === approvedPostId)
        if (!approvedPost) return
        
        // Find similar posts that don't have a decision
        reviewPosts.forEach(post => {
          // Skip if already has a decision or is the same post
          if (post.id === approvedPostId || reviewDecisions.has(post.id)) return
          
          // Check if posts are similar
          if (arePostsSimilar(approvedPost, post)) {
            // Auto-discard (delete) similar posts that don't have a decision
            autoDiscardedPosts.add(post.id)
            deletePromises.push(
              fetch('/api/posts/delete', {
                method: 'DELETE',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${deleteToken}`,
                },
                body: JSON.stringify({ postId: post.id, userId: user?.uid })
              }).then(response => {
                if (!response.ok) {
                  console.error(`Failed to auto-discard post ${post.id}`)
                }
              }).catch(error => {
                console.error(`Error auto-discarding post ${post.id}:`, error)
              })
            )
          }
        })
      }
    })
    
    // Delete auto-discarded posts
    if (deletePromises.length > 0) {
      await Promise.all(deletePromises)
      await refreshPosts()
      toast.info(autoDiscardedPosts.size === 1 ? tToasts('autoDiscarded', { count: autoDiscardedPosts.size }) : tToasts('autoDiscardedPlural', { count: autoDiscardedPosts.size }))
      
      // After auto-discarding, refresh the component state
      // The reviewPosts will be updated on next render, so we'll check again after a brief delay
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    
    // Check unresolved posts (after refresh, reviewPosts should be updated)
    // Filter out posts that were auto-discarded
    const currentReviewPosts = scheduledPosts
      .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
    
    const unresolvedPosts = currentReviewPosts.filter(post => 
      !reviewDecisions.has(post.id) && !autoDiscardedPosts.has(post.id)
    )

    if (unresolvedPosts.length > 0) {
      toast.error(unresolvedPosts.length === 1 ? tToasts('resolveAllPosts', { count: unresolvedPosts.length }) : tToasts('resolveAllPostsPlural', { count: unresolvedPosts.length }))
      return
    }

    // Validate media requirements for posts being approved
    // Use currentReviewPosts which is computed from the latest scheduledPosts
    const mediaValidationErrors: string[] = []

    reviewDecisions.forEach((decision, postId) => {
      if (decision === 'approve') {
        const post = currentReviewPosts.find(p => p.id === postId)
        if (post) {
          // Validate media requirements for each platform
          if (!post.platforms || post.platforms.length === 0) {
            return // Skip if no platforms
          }

          const mediaUrls = post.content?.mediaUrls || []
          const hasMedia = mediaUrls.length > 0

          // Check each platform for media requirements
          for (const platform of post.platforms) {
            if (!platform) continue

            const platformLower = platform.toLowerCase().trim()
            
            // Check if platform requires media
            if (isMediaRequired(platformLower)) {
              const requiredTypes = getRequiredMediaTypes(platformLower)
              const specs = getPlatformSpecs(platformLower)
              
              if (!specs) continue // Skip if platform not found in specs

              if (!hasMedia) {
                // No media at all - check if any type is required
                const displayName = specs.displayName
                const requiredTypesStr = requiredTypes.length > 0 
                  ? requiredTypes.join(' or ')
                  : 'media'
                mediaValidationErrors.push(
                  `Post scheduled for ${new Date(post.scheduledFor).toLocaleDateString()} requires ${requiredTypesStr} for ${displayName}, but no media is attached.`
                )
                continue
              }

              // Check if media type matches requirements
              let hasRequiredMediaType = false
              
              if (requiredTypes.includes('video')) {
                // Platform requires video - check if any media URL is a video
                hasRequiredMediaType = mediaUrls.some(url => {
                  const mediaType = detectMediaTypeFromPath(url)
                  return mediaType === 'video'
                })
              } else if (requiredTypes.includes('image')) {
                // Platform requires image - check if any media URL is an image
                // Note: video can also satisfy image requirement for some platforms
                hasRequiredMediaType = mediaUrls.some(url => {
                  const mediaType = detectMediaTypeFromPath(url)
                  return mediaType === 'image' || mediaType === 'video'
                })
              } else {
                // Platform requires some media but we don't know which type
                hasRequiredMediaType = true // If we have any media, it should be fine
              }

              if (!hasRequiredMediaType) {
                const displayName = specs.displayName
                const requiredTypesStr = requiredTypes.length > 0 
                  ? requiredTypes.join(' or ')
                  : 'media'
                mediaValidationErrors.push(
                  `Post scheduled for ${new Date(post.scheduledFor).toLocaleDateString()} requires ${requiredTypesStr} for ${displayName}, but the attached media does not match this requirement.`
                )
              }
            }
          }
        }
      }
    })

    // If there are media validation errors, show them and prevent approval
    if (mediaValidationErrors.length > 0) {
      toast.error(
        mediaValidationErrors.length === 1
          ? tToasts('missingMedia', { count: mediaValidationErrors.length, error: mediaValidationErrors[0] })
          : tToasts('missingMediaPlural', { count: mediaValidationErrors.length, error: mediaValidationErrors[0] })
      )
      return
    }

    // Validate that approved posts are not scheduled in the past
    const pastScheduledPosts: string[] = []
    const now = new Date()

    reviewDecisions.forEach((decision, postId) => {
      if (decision === 'approve') {
        const post = currentReviewPosts.find(p => p.id === postId)
        if (post && new Date(post.scheduledFor) <= now) {
          pastScheduledPosts.push(postId)
        }
      }
    })

    if (pastScheduledPosts.length > 0) {
      toast.error(
        pastScheduledPosts.length === 1
          ? tToasts('scheduledInPast', { count: pastScheduledPosts.length })
          : tToasts('scheduledInPastPlural', { count: pastScheduledPosts.length })
      )
      return
    }

    setIsFinishingReview(true)
    try {
      // Group posts by decision type
      const toApprove: string[] = []
      const toKeepAsDraft: string[] = []
      const toDiscard: string[] = []

      reviewDecisions.forEach((decision, postId) => {
        if (decision === 'approve') {
          toApprove.push(postId)
        } else if (decision === 'draft') {
          toKeepAsDraft.push(postId)
        } else if (decision === 'discard') {
          toDiscard.push(postId)
        }
      })

      const response = await fetch('/api/posts/finish-review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${deleteToken}`,
        },
        body: JSON.stringify({
          toApprove,
          toKeepAsDraft,
          toDiscard,
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Clear saved decisions from localStorage
        localStorage.removeItem(storageKey)

        // Reset the initial load flag so new decisions can be loaded if needed
        hasLoadedInitialDecisions.current = false

        // Refresh posts and campaigns to show updated status
        await refreshPosts()
        await refreshData()

        // Check for per-post failures and warnings in approved posts
        const approvedResults = data.results?.approved || []
        const failedApprovals = approvedResults.filter((r: { success: boolean; error?: string }) => !r.success)
        const warningApprovals = approvedResults.filter((r: { success: boolean; warning?: string }) => r.success && r.warning)

        if (failedApprovals.length > 0) {
          failedApprovals.forEach((r: { postId: string; error?: string }) => {
            toast.warning(`Post couldn't be scheduled: ${r.error || 'Unknown error'}`)
          })
        }

        if (warningApprovals.length > 0) {
          warningApprovals.forEach((r: { postId: string; warning?: string }) => {
            toast.warning(r.warning || 'Post approved with warnings')
          })
        }

        // Show overall success message only if no failures or warnings
        if (failedApprovals.length === 0 && warningApprovals.length === 0) {
          toast.success(data.message || tToasts('reviewCompleted'))
        } else {
          // Show a summary toast alongside the specific warnings
          toast.success(data.message || tToasts('reviewCompleted'))
        }

        // Redirect to campaign overview page
        router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
      } else {
        toast.error(data.error || tToasts('reviewError'))
      }
    } catch (error) {
      console.error('Error finishing review:', error)
      toast.error(tToasts('reviewError'))
    } finally {
      setIsFinishingReview(false)
    }
  }


  // Handle sidebar post selection
  const handlePostSelect = React.useCallback(async (postId: string | null) => {
    // Guard against rapid clicks — queue only the final destination
    if (isSwitchingPostRef.current) {
      queuedPostSelectRef.current = postId
      return
    }

    isSwitchingPostRef.current = true
    try {
      // Flush and await any pending autosave before switching
      // This ensures DB data is fresh when the new post initializes
      if (editingPost) {
        if (autosaveTimeoutRef.current) {
          clearTimeout(autosaveTimeoutRef.current)
          autosaveTimeoutRef.current = null
        }
        await autoSaveRef.current()
      }

      // If the user clicked another post while we were saving, go there instead
      const finalPostId = queuedPostSelectRef.current !== undefined
        ? queuedPostSelectRef.current
        : postId
      queuedPostSelectRef.current = undefined

      setSelectedPostId(finalPostId)
      setIsCurrentPostValid(true) // Reset validation state for the new post
      if (finalPostId) {
        setCurrentView('post')
      }
    } finally {
      isSwitchingPostRef.current = false
    }
  }, [editingPost])

  // Handle calendar selection
  const handleCalendarSelect = React.useCallback(() => {
    setSelectedPostId(null)
    setCurrentView('calendar')
  }, [])

  // Handle view change from sidebar
  const handleViewChange = React.useCallback((view: 'summary' | 'calendar' | 'post') => {
    setCurrentView(view)
    if (view === 'calendar') {
      setSelectedPostId(null)
    }
  }, [])

  // Handler for when single content is generated from AI modal
  const handleAIGenerateContent = React.useCallback(async (generatedContent: string, imageOptions?: ImageGenerationOptions) => {
    if (!selectedPostId) return

    // Update the edit content state
    setEditContent(generatedContent)

    // Handle generated image if present
    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage

        if (!user?.uid) {
          throw new Error('Not authenticated')
        }

        toast.info('Uploading image...')

        // Convert base64 to File
        const byteCharacters = atob(base64Data)
        const byteNumbers = new Array(byteCharacters.length)
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i)
        }
        const byteArray = new Uint8Array(byteNumbers)
        const blob = new Blob([byteArray], { type: mimeType })
        const extension = mimeType.split('/')[1] || 'png'
        const file = new File([blob], `ai-generated-${Date.now()}.${extension}`, { type: mimeType })

        // Upload to Firebase Storage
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
            userId: user.uid,
            tags: ['ai-generated', 'campaign-review']
          })
        })

        // Add the image to the post
        setKeptMediaUrls(prev => [...prev, firebaseUrl])

        toast.success('Content and image generated successfully')
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success('Content generated successfully')
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success('Content generated successfully')
    }
  }, [selectedPostId, user?.uid, workspaceId])

  // Handler for when platform-specific content is generated from AI modal
  const handleAIGeneratePlatformContent = React.useCallback(async (generatedPlatformTexts: Record<string, string>, imageOptions?: ImageGenerationOptions) => {
    if (!selectedPostId) return

    // Set the platform texts (isPlatformOptimized is derived from platformTexts)
    setPlatformTexts(generatedPlatformTexts)

    // Set the first platform as active tab
    const firstPlatform = Object.keys(generatedPlatformTexts)[0]
    if (firstPlatform) {
      setActiveTab(firstPlatform)
    }

    // Also update editContent with the first platform's text for display
    if (firstPlatform && generatedPlatformTexts[firstPlatform]) {
      setEditContent(generatedPlatformTexts[firstPlatform])
    }

    // Handle generated image if present
    if (imageOptions?.generatedImage) {
      try {
        const { base64Data, mimeType } = imageOptions.generatedImage

        if (!user?.uid) {
          throw new Error('Not authenticated')
        }

        toast.info('Uploading image...')

        // Convert base64 to File
        const byteCharacters = atob(base64Data)
        const byteNumbers = new Array(byteCharacters.length)
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i)
        }
        const byteArray = new Uint8Array(byteNumbers)
        const blob = new Blob([byteArray], { type: mimeType })
        const extension = mimeType.split('/')[1] || 'png'
        const file = new File([blob], `ai-generated-${Date.now()}.${extension}`, { type: mimeType })

        // Upload to Firebase Storage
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
            userId: user.uid,
            tags: ['ai-generated', 'campaign-review']
          })
        })

        // Add the image to the post
        setKeptMediaUrls(prev => [...prev, firebaseUrl])

        toast.success('Platform-optimized content and image generated')
      } catch (error) {
        console.error('Error uploading generated image:', error)
        toast.success('Platform-optimized content generated')
        toast.error('Failed to upload generated image')
      }
    } else {
      toast.success('Content optimized for each platform')
    }
  }, [selectedPostId, user?.uid, workspaceId])

  // Update sidebar props whenever relevant state changes
  React.useEffect(() => {
    if (!campaign) {
      setSidebarProps(null)
      return
    }

    setSidebarProps({
      posts: reviewPosts,
      selectedPostId: selectedPostId,
      onPostSelect: handlePostSelect,
      onCalendarSelect: handleCalendarSelect,
      showCalendar: true,
      reviewDecisions: reviewDecisions,
      title: tSidebar('title'),
      subtitle: `${campaign?.name || 'Campaign'} • ${t('posts', { count: reviewPosts.length })}`,
      totalDraftPosts: draftPosts.length,
      onBack: () => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`),
      backLabel: t('backToCampaign'),
      onApproveAll: handleApproveAll,
      onDiscardAll: handleDiscardAll,
      onClearAll: handleClearAll,
      pendingPostsCount: pendingPostsCount,
      postsWithDecisionsCount: postsWithDecisionsCount,
      onAddPost: handleAddPost,
      onDeletePost: handleDeletePost,
      showNavigation: true,
      currentView: currentView,
      onViewChange: handleViewChange,
      totalPublications: totalPublications,
    })
  }, [
    campaign,
    reviewPosts,
    selectedPostId,
    reviewDecisions,
    draftPosts.length,
    pendingPostsCount,
    postsWithDecisionsCount,
    totalPublications,
    currentView,
    setSidebarProps,
    workspaceId,
    campaignId,
    router,
    handleAddPost,
    handleDeletePost,
    handleApproveAll,
    handleDiscardAll,
    handleClearAll,
    handlePostSelect,
    handleCalendarSelect,
    handleViewChange,
    t,
    tSidebar,
  ])

  // Early returns - must come AFTER all hooks to prevent hook count mismatch
  if (!campaign || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  // If review is already completed, show loading while redirecting
  if (campaign.reviewCompletedAt) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  // Show generating state if posts are being generated in background
  if (isPostGenerating) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy dark:text-palette-cream hover:bg-palette-gold/10 dark:hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
          </Button>

          <Card className="border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/20">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 border-4 border-purple-500 dark:border-purple-400 border-t-transparent rounded-full animate-spin mb-4"></div>
              <h3 className="text-lg font-semibold text-purple-800 dark:text-purple-200 mb-2">
                {t('generatingPosts', { defaultValue: 'Generating Posts' })}
              </h3>
              <p className="text-purple-700 dark:text-purple-300 text-sm text-center max-w-sm mb-4">
                {t('generatingPostsProgress', {
                  current: postGenerationProgress?.current || 0,
                  total: postGenerationProgress?.total || 0,
                  defaultValue: `${postGenerationProgress?.current || 0} of ${postGenerationProgress?.total || 0} posts generated`
                })}
              </p>
              <p className="text-purple-600 dark:text-purple-400 text-xs text-center">
                {t('generatingPostsHint', { defaultValue: 'This page will automatically update when generation completes.' })}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  // Show error state if post generation failed
  if (hasPostFailed && reviewPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy dark:text-palette-cream hover:bg-palette-gold/10 dark:hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
          </Button>

          <Card className="border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mb-4">
                <AlertTriangle className="h-8 w-8 text-red-600 dark:text-red-400" />
              </div>
              <h3 className="text-lg font-semibold text-red-800 dark:text-red-200 mb-2">
                {t('postGenerationFailed', { defaultValue: 'Post Generation Failed' })}
              </h3>
              {postGenerationError && (
                <p className="text-red-600 dark:text-red-400 text-sm text-center max-w-sm mb-4">
                  {postGenerationError}
                </p>
              )}
              <p className="text-palette-navy/60 dark:text-palette-cream/70 text-sm text-center max-w-sm mb-6">
                {t('postGenerationFailedDescription', { defaultValue: 'You can retry post generation from the campaign plan page.' })}
              </p>
              <Button
                className="bg-red-600 hover:bg-red-600 text-white shadow-none"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/plan`)}
              >
                {t('goToPlan', { defaultValue: 'Go to Plan' })}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  if (reviewPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToCampaign', { defaultValue: 'Back to Campaign' })}
          </Button>

          <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-green-50 dark:bg-green-900/30 rounded-full flex items-center justify-center mb-4">
                <CheckCircle2 className="h-8 w-8 text-green-600 dark:text-green-400" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-2">
                {t('noPosts')}
              </h3>
              <p className="text-palette-navy/60 dark:text-palette-cream/70 text-sm text-center max-w-sm mb-6">
                {t('noPostsDescription', { defaultValue: 'There are no draft or scheduled posts for this campaign yet.' })}
              </p>
              <Button
                className="bg-palette-dark hover:bg-palette-dark dark:bg-palette-orange dark:hover:bg-palette-orange text-white shadow-none"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              >
                {t('viewCampaign', { defaultValue: 'View Campaign' })}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  // Block access if post generation job is active
  if (activeJob) {
    return (
      <div className="flex-1 overflow-hidden bg-white dark:bg-background h-full flex items-center justify-center">
        <CampaignGenerationOverlay
          open={true}
          totalPosts={activeJob.total}
          currentCount={activeJob.completed}
          title={tLoaders('generatingCampaignPosts')}
          message={`${activeJob.total === 1 
            ? tLoaders('creatingPosts', { current: activeJob.completed, total: activeJob.total })
            : tLoaders('creatingPostsPlural', { current: activeJob.completed, total: activeJob.total })} ${tLoaders('pleaseWait')}`}
        />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-hidden bg-white dark:bg-background h-full">
      {/* Main Content */}
      <div className={`flex-1 h-full ${currentView === 'post' ? 'overflow-hidden relative' : 'overflow-auto'}`}>
      {/* Summary View - with constrained width */}
      {currentView === 'summary' && (
        <div className="max-w-6xl mx-auto px-6 md:px-8 pt-8 pb-8">
        {currentView === 'summary' && (
          <div className="w-full space-y-8">
            {/* Page Header */}
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{t('summaryTitle')}</h1>
              <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-1">
                {campaign?.name && `${campaign.name} • `}
                {t('overview')}
              </p>
            </div>

            {/* Section 1: Review Status */}
            <div className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-palette-cream/40">Review Status</h2>

              {/* Progress Bar */}
              <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-5">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-gray-700 dark:text-palette-cream/80">{summaryMetrics.reviewedPosts} of {summaryMetrics.totalPosts} posts reviewed</span>
                  <span className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.completionRate}%</span>
                </div>
                <div className="h-2 bg-gray-100 dark:bg-palette-dark rounded-full overflow-hidden">
                  {summaryMetrics.completionRate > 0 && (
                    <div
                      className="h-full bg-palette-dark dark:bg-palette-orange rounded-full transition-all duration-500"
                      style={{ width: `${summaryMetrics.completionRate}%` }}
                    />
                  )}
                </div>
              </div>

              {/* Status Cards */}
              <div className="grid grid-cols-4 gap-3">
                <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                  <p className="text-xs text-gray-500 dark:text-palette-cream/50 mb-2">{tSummary('totalPosts')}</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPosts}</p>
                </div>
                <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2 h-2 rounded-full bg-green-500" />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50">{tSummary('approved')}</p>
                  </div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.approvedPosts}</p>
                </div>
                <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2 h-2 rounded-full bg-amber-500" />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50">Pending</p>
                  </div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.pendingReview}</p>
                </div>
                <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                  <div className="flex items-center gap-1.5 mb-2">
                    <div className="w-2 h-2 rounded-full bg-red-500" />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50">{tSummary('discarded')}</p>
                  </div>
                  <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.discardedPosts}</p>
                </div>
              </div>
            </div>

            {/* Section 2: Campaign Details */}
            <div className="space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-palette-cream/40">Campaign Details</h2>

              <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter divide-y divide-gray-100 dark:divide-palette-cream/5">
                {/* Schedule Row */}
                <div className="p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <CalendarIcon className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{tSummary('dateRange')}</h3>
                  </div>

                  {summaryMetrics.dateRange.minDate && summaryMetrics.dateRange.maxDate ? (
                    <div className="space-y-4">
                      <div className="flex items-center">
                        <div className="text-center min-w-[72px]">
                          <p className="text-xs text-gray-400 dark:text-palette-cream/40 mb-0.5">Start</p>
                          <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
                            {summaryMetrics.dateRange.minDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                          </p>
                        </div>
                        <div className="flex-1 mx-4 h-[2px] bg-gray-200 dark:bg-palette-cream/10 rounded-full relative">
                          <div className="absolute inset-0 bg-palette-dark/30 dark:bg-palette-orange/30 rounded-full" />
                        </div>
                        <div className="text-center min-w-[72px]">
                          <p className="text-xs text-gray-400 dark:text-palette-cream/40 mb-0.5">End</p>
                          <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
                            {summaryMetrics.dateRange.maxDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-6 text-center">
                        <div>
                          <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.dateRange.daysSpan}</p>
                          <p className="text-xs text-gray-400 dark:text-palette-cream/40">{summaryMetrics.dateRange.daysSpan === 1 ? 'day' : 'days'}</p>
                        </div>
                        <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                          <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.avgPostsPerDay}</p>
                          <p className="text-xs text-gray-400 dark:text-palette-cream/40">posts/day</p>
                        </div>
                        <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                          <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.scheduledPostsCount}</p>
                          <p className="text-xs text-gray-400 dark:text-palette-cream/40">scheduled</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 dark:text-palette-cream/40">{tSummary('noDatesScheduled')}</p>
                  )}
                </div>

                {/* Platforms Row */}
                <div className="p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <Users className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">Platforms</h3>
                  </div>

                  {summaryMetrics.platformCounts.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {summaryMetrics.platformCounts.map(({ platform, count }) => {
                        const logo = getPlatformLogo(platform.toLowerCase())
                        const displayName = getPlatformDisplayName(platform)
                        return (
                          <div
                            key={platform}
                            className="flex items-center gap-2 pl-2.5 pr-3 py-1.5 rounded-full border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark"
                          >
                            {logo && (
                              <NextImage src={logo} alt={displayName} width={16} height={16} className="rounded-sm flex-shrink-0" />
                            )}
                            <span className="text-xs font-medium text-gray-700 dark:text-palette-cream">{displayName}</span>
                            <span className="text-xs font-semibold text-gray-500 dark:text-palette-cream/50">{count}</span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 dark:text-palette-cream/40">No platforms assigned</p>
                  )}
                </div>

                {/* Content Stats Row */}
                <div className="p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <FileText className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">Content</h3>
                  </div>
                  <div className="flex gap-6 text-center">
                    <div>
                      <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPublications}</p>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/40">publications</p>
                    </div>
                    <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                      <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.avgCharactersPerPost.toLocaleString()}</p>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/40">avg chars</p>
                    </div>
                    <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                      <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithMedia}</p>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/40">with media</p>
                    </div>
                    <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                      <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithVideo}</p>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/40">video</p>
                    </div>
                    <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                      <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.textOnlyPosts}</p>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/40">text only</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Content Types */}
            {(summaryMetrics.themes.length > 0 || summaryMetrics.goals.length > 0) && (
              <div className="space-y-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-palette-cream/40">Content Types</h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Themes */}
                  {summaryMetrics.themes.length > 0 && (
                    <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-5">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream mb-3">Themes</h3>
                      <div className="space-y-2">
                        {summaryMetrics.themes.map(({ theme, count }) => (
                          <div key={theme} className="flex items-center justify-between">
                            <span className="text-sm text-gray-600 dark:text-palette-cream/70 truncate mr-3">{theme}</span>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <div className="w-16 h-1.5 bg-gray-100 dark:bg-palette-dark rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-palette-dark dark:bg-palette-orange rounded-full"
                                  style={{ width: `${Math.round((count / summaryMetrics.totalPosts) * 100)}%` }}
                                />
                              </div>
                              <span className="text-xs font-medium text-gray-500 dark:text-palette-cream/50 w-5 text-right">{count}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Goals */}
                  {summaryMetrics.goals.length > 0 && (
                    <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-5">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream mb-3">Goals</h3>
                      <div className="space-y-2">
                        {summaryMetrics.goals.map(({ goal, count }) => (
                          <div key={goal} className="flex items-center justify-between">
                            <span className="text-sm text-gray-600 dark:text-palette-cream/70 truncate mr-3">{goal}</span>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <div className="w-16 h-1.5 bg-gray-100 dark:bg-palette-dark rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-palette-dark dark:bg-palette-orange rounded-full"
                                  style={{ width: `${Math.round((count / summaryMetrics.totalPosts) * 100)}%` }}
                                />
                              </div>
                              <span className="text-xs font-medium text-gray-500 dark:text-palette-cream/50 w-5 text-right">{count}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      )}

      {/* Calendar View - full width and height, with sidebar offset */}
      {currentView === 'calendar' && (
        <div className="w-full h-full pl-[calc(20rem+1rem)] pr-4 py-4">
          <FullCalendar
              posts={scheduledPosts.filter(p => p.status !== 'draft')}
              draftPosts={reviewPosts}
              campaigns={campaigns}
              socialAccounts={socialAccounts}
              currentCampaignId={campaignId}
              locale={locale}
              readOnly={true}
              initialDate={reviewPosts[0]?.scheduledFor}
              t={{
                viewModes: {
                  month: tCalendarPage('viewModes.month'),
                  week: tCalendarPage('viewModes.week'),
                },
                aggregationMode: {
                  aggregated: tCalendarPage('aggregationMode.aggregated'),
                  publications: tCalendarPage('aggregationMode.publications'),
                },
                weekOf: tCalendarPage('weekOf'),
                legend: {
                  status: tCalendarPage('legend.status'),
                  platforms: tCalendarPage('legend.platforms'),
                },
                status: {
                  published: tCalendarPage('status.published'),
                  failed: tCalendarPage('status.failed'),
                  scheduled: tCalendarPage('status.scheduled'),
                },
                platforms: {
                  x: tCalendarPage('platforms.x'),
                  linkedin: tCalendarPage('platforms.linkedin'),
                  facebook: tCalendarPage('platforms.facebook'),
                  threads: tCalendarPage('platforms.threads'),
                  youtube: tCalendarPage('platforms.youtube'),
                  instagram: tCalendarPage('platforms.instagram'),
                  tiktok: tCalendarPage('platforms.tiktok'),
                  pinterest: tCalendarPage('platforms.pinterest'),
                },
                clickToHide: tCalendarPage('clickToHide'),
                clickToShow: tCalendarPage('clickToShow'),
                toasts: {
                  cannotReschedulePast: tCalendarPage('toasts.cannotReschedulePast'),
                  postRescheduled: tCalendarPage('toasts.postRescheduled'),
                  failedToReschedule: tCalendarPage('toasts.failedToReschedule'),
                },
                months: {
                  january: tCalendarPage('months.january'),
                  february: tCalendarPage('months.february'),
                  march: tCalendarPage('months.march'),
                  april: tCalendarPage('months.april'),
                  may: tCalendarPage('months.may'),
                  june: tCalendarPage('months.june'),
                  july: tCalendarPage('months.july'),
                  august: tCalendarPage('months.august'),
                  september: tCalendarPage('months.september'),
                  october: tCalendarPage('months.october'),
                  november: tCalendarPage('months.november'),
                  december: tCalendarPage('months.december'),
                },
                daysOfWeek: {
                  monday: tCalendarPage('daysOfWeek.monday'),
                  tuesday: tCalendarPage('daysOfWeek.tuesday'),
                  wednesday: tCalendarPage('daysOfWeek.wednesday'),
                  thursday: tCalendarPage('daysOfWeek.thursday'),
                  friday: tCalendarPage('daysOfWeek.friday'),
                  saturday: tCalendarPage('daysOfWeek.saturday'),
                  sunday: tCalendarPage('daysOfWeek.sunday'),
                },
                scheduled: t('scheduled', { defaultValue: 'Scheduled' }),
                pendingReview: t('pendingReview', { defaultValue: 'Pending Review' }),
              } as FullCalendarTranslations}
              onPostClick={(p) => {
                // Select the post in sidebar if it's a review post
                const postIndex = reviewPosts.findIndex(post => post.id === p.id)
                if (postIndex >= 0) {
                  handlePostSelect(p.id)
                } else {
                  // For other scheduled posts, show the post details modal
                  setSelectedPostForPreview(p)
                }
              }}
            />
        </div>
      )}
      
      {/* Single Post View - Using ComposeCanvas with compose page layout */}
      {currentView === 'post' && selectedPost ? (
        <div className="w-full h-full py-3 sm:py-4 md:py-6 lg:py-8 pl-[calc(20rem+4rem)] overflow-hidden transition-all duration-200">
          <ComposeCanvas
            workspaceId={workspaceId}
            campaignId={campaignId}
            campaign={campaign}
            reviewPosts={reviewPosts}
            scheduledPosts={scheduledPosts}
            campaigns={campaigns}
            socialAccounts={socialAccounts}
            currentView={currentView}
            selectedPostId={selectedPostId}
            onPostSelect={handlePostSelect}
            onViewChange={handleViewChange}
            refreshPosts={refreshPosts}
            user={user}
            mode="review"
            reviewDecision={getPostReviewDecision(selectedPostId || '')}
            onApprove={selectedPostId ? () => handleMarkPostForApproval(selectedPostId) : undefined}
            onMarkAsDraft={selectedPostId ? () => handleMarkPostAsDraft(selectedPostId) : undefined}
            onDiscard={selectedPostId ? () => handleMarkPostForDiscard(selectedPostId) : undefined}
            onClearDecision={selectedPostId ? () => handleClearDecision(selectedPostId) : undefined}
            // Platform optimization props
            platformTexts={platformTexts}
            onPlatformTextsChange={setPlatformTexts}
            activeTab={activeTab}
            onActiveTabChange={setActiveTab}
            onAddPlatformTab={handleAddPlatformTab}
            onRemovePlatformTab={handleRemovePlatformTab}
            isOptimizingPlatforms={isOptimizingPlatforms}
            onContentChange={setEditContent}
            onValidationChange={setIsCurrentPostValid}
            onPlatformsChange={setEditPlatforms}
            platforms={editPlatforms}
          />
        </div>
      ) : null}
      
      {/* Bulk Action Confirmation Dialog */}
      <BulkActionConfirmationDialog
        open={bulkActionDialog.open}
        onOpenChange={(open) => setBulkActionDialog({ ...bulkActionDialog, open })}
        onConfirm={bulkActionDialog.action === 'approve' ? confirmApproveAll : bulkActionDialog.action === 'discard' ? confirmDiscardAll : confirmClearAll}
        action={bulkActionDialog.action}
        count={bulkActionDialog.count}
      />

      {/* AI Content Generation Modal */}
      <AIContentModal
        open={showAIContentModal}
        onOpenChange={setShowAIContentModal}
        workspaceId={workspaceId}
        brandDna={brandDna}
        campaign={campaign}
        selectedPlatforms={(() => {
          const post = reviewPosts.find(p => p.id === selectedPostId)
          return post?.platforms || []
        })()}
        onGenerateContent={handleAIGenerateContent}
        onGeneratePlatformContent={handleAIGeneratePlatformContent}
      />

      {/* Fixed Finish Review Button - Bottom Right (shown in all views) */}
      {allPostsResolved && draftPosts.length > 0 && (
        <FixedActionButton
          onClick={handleFinishReview}
          disabled={isFinishingReview}
          loading={isFinishingReview}
          icon={<CheckCheck className="h-6 w-6" />}
          title="Finish review and process all decisions"
          className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-600 hover:to-green-700 text-white"
        >
          {isFinishingReview ? 'Processing...' : `Finish Review (${pendingDecisionsCount} decision${pendingDecisionsCount === 1 ? '' : 's'})`}
        </FixedActionButton>
      )}

      {/* Post Details Modal for scheduled posts from other campaigns */}
      {selectedPostForPreview && (
        <PostDetailsModal
          post={selectedPostForPreview}
          campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
          socialAccounts={socialAccounts}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedPostForPreview(null)
            }
          }}
        />
      )}
      </div>
    </div>
  )
}


