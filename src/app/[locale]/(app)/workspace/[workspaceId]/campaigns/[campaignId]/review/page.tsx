'use client'

import React, { useCallback } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  CheckCircle2,
  Clock,
  CheckCheck,
  XCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Users,
  Calendar as CalendarIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { canEditOrDeletePost as canEditOrDeletePostUtil } from '@/lib/utils'
import { PostHoverPreviewWrapper } from '@/components/posts/previews/post-hover-preview'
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
import { Image as ImageIcon } from 'lucide-react'
import { useCampaignSidebar } from '@/components/workspace/campaign-sidebar-provider'
import { BulkActionConfirmationDialog } from '@/components/ui/bulk-action-confirmation-dialog'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'
import { useActiveCampaignJob } from '@/hooks/use-active-campaign-job'
import { useCampaignPlanStatus } from '@/hooks/use-campaign-plan-status'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { useTranslations, useLocale } from 'next-intl'
import { AlertTriangle } from 'lucide-react'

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


// Small monthly calendar showing expected publish dates
function ScheduleOverviewCalendar({ posts, campaigns, campaignId, className = '', onOpenPost, locale = 'en' }: { posts: ScheduledPost[]; campaigns: Campaign[]; campaignId: string; className?: string; onOpenPost: (post: ScheduledPost) => void; locale?: string }) {
  const firstDate = posts[0]?.scheduledFor ?? new Date()
  const [monthDate, setMonthDate] = React.useState(new Date(firstDate.getFullYear(), firstDate.getMonth(), 1))

  const goPrev = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))
  const goNext = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))

  // Color palette for campaigns (gold for current campaign, then other colors)
  const campaignColors = React.useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    
    // Always assign gold to current campaign
    map.set(campaignId, colors[0])
    
    // Assign other colors to remaining campaigns
    const otherCampaigns = campaigns.filter(c => c.id !== campaignId)
    otherCampaigns.forEach((campaign, index) => {
      map.set(campaign.id, colors[(index + 1) % colors.length])
    })
    
    return map
  }, [campaigns, campaignId])

  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()
  const firstWeekday = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).getDay()

  const postsByDay = React.useMemo(() => {
    const map = new Map<string, ScheduledPost[]>()
    posts.forEach(p => {
      const d = new Date(p.scheduledFor)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      const prev = map.get(key) || []
      prev.push(p)
      map.set(key, prev)
    })
    return map
  }, [posts])

  const isSameDay = (a: Date, y: number, m: number, d: number) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d
  const today = new Date()

  const monthLabel = monthDate.toLocaleString(locale, { month: 'long', year: 'numeric' })
  const weeks: Array<Array<{ day?: number }>> = []
  let currentWeek: Array<{ day?: number }> = []
  for (let i = 0; i < firstWeekday; i++) currentWeek.push({})
  for (let d = 1; d <= daysInMonth; d++) {
    currentWeek.push({ day: d })
    if (currentWeek.length === 7) { weeks.push(currentWeek); currentWeek = [] }
  }
  if (currentWeek.length) { while (currentWeek.length < 7) currentWeek.push({}); weeks.push(currentWeek) }

  // Get campaigns that have posts in the date range
  const campaignsWithPosts = React.useMemo(() => {
    const campaignIds = new Set(posts.map(p => p.campaignId).filter(Boolean))
    const result = campaigns.filter(c => campaignIds.has(c.id))
    // Add current campaign if it has posts or if we're viewing it
    if (!result.find(c => c.id === campaignId) && campaigns.find(c => c.id === campaignId)) {
      result.unshift(campaigns.find(c => c.id === campaignId)!)
    }
    // Check if there are posts without campaign
    const hasNoCampaignPosts = posts.some(p => !p.campaignId)
    
    return { campaigns: result, hasNoCampaignPosts }
  }, [posts, campaigns, campaignId])

  return (
    <Card className={`border-none bg-white dark:bg-palette-dark-lighter shadow-none ${className}`}>
      <CardHeader className="py-3 bg-white dark:bg-palette-dark-lighter">
        <CardTitle className="text-base text-palette-navy dark:text-palette-cream flex items-center justify-between">
          <button aria-label="Previous month" onClick={goPrev} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-palette-cream/10 border border-gray-200 dark:border-palette-cream/10">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>{monthLabel}</span>
          <button aria-label="Next month" onClick={goNext} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-palette-cream/10 border border-gray-200 dark:border-palette-cream/10">
            <ChevronRight className="h-4 w-4" />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 pb-4 bg-white dark:bg-palette-dark-lighter">
        <div className="w-full overflow-hidden bg-white dark:bg-palette-dark-lighter">
          <div className="grid grid-cols-7 text-xs text-gray-600 dark:text-palette-cream/70 mb-2 bg-white dark:bg-palette-dark-lighter">
            {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
              <div key={d} className="text-center py-1 font-medium min-w-0">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0 border-t border-gray-200 dark:border-palette-cream/10 w-full bg-white dark:bg-palette-dark-lighter">
            {weeks.map((week, wi) => (
              <React.Fragment key={wi}>
                {week.map((cell, ci) => {
                  const y = monthDate.getFullYear(); const m = monthDate.getMonth();
                  const key = cell.day ? `${y}-${m}-${cell.day}` : `${y}-${m}-x-${wi}-${ci}`
                  const dayPosts = cell.day ? (postsByDay.get(key) || []) : []
                  const isToday = cell.day ? isSameDay(today, y, m, cell.day) : false
                  const rightBorder = ci === 6 ? '' : 'border-r'
                  return (
                    <div
                      key={key}
                      className={`h-16 border-b ${rightBorder} border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter flex flex-col p-2 min-w-0 ${isToday ? 'ring-1 ring-palette-gold' : ''}`}
                    >
                      <div className="text-xs text-gray-700 dark:text-palette-cream font-medium leading-none mb-1.5">{cell.day || ''}</div>
                      {dayPosts.length > 0 ? (
                        <div className="flex items-center justify-start gap-1 flex-wrap mt-auto pt-0.5">
                          {dayPosts.slice(0, 8).map(p => {
                            const postColor = p.campaignId ? (campaignColors.get(p.campaignId) || 'bg-gray-400') : 'bg-gray-400'
                            const postCampaign = campaigns.find(c => c.id === p.campaignId)
                            return (
                              <PostHoverPreviewWrapper
                                key={p.id}
                                post={p}
                                campaignName={postCampaign?.name}
                              >
                                <button
                                  onClick={() => onOpenPost(p)}
                                  title={p.content?.text?.slice(0, 60) || 'Post'}
                                  className={`h-2.5 w-2.5 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition flex-shrink-0`}
                                />
                              </PostHoverPreviewWrapper>
                            )
                          })}
                          {dayPosts.length > 8 && (
                            <span className="text-[10px] text-gray-600 dark:text-palette-cream/70 ml-1 flex-shrink-0">+{dayPosts.length - 8}</span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
        
        {/* Legend */}
        {campaignsWithPosts.campaigns.length > 0 || campaignsWithPosts.hasNoCampaignPosts ? (
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4 border-t border-gray-200 dark:border-palette-cream/10">
            {campaignsWithPosts.campaigns.map(campaign => (
              <div key={campaign.id} className="flex items-center gap-1.5">
                <div className={`h-2.5 w-2.5 rounded-full shadow ${campaignColors.get(campaign.id) || 'bg-gray-400'}`} />
                <span className="text-xs text-gray-700 dark:text-palette-cream font-medium">{campaign.name}</span>
              </div>
            ))}
            {campaignsWithPosts.hasNoCampaignPosts && (
              <div className="flex items-center gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full shadow bg-gray-400" />
                <span className="text-xs text-gray-700 dark:text-palette-cream font-medium">No Campaign</span>
              </div>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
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
  const tCalendar = useTranslations('campaigns.review.calendar')
  const tToasts = useTranslations('campaigns.review.toasts')
  const tLoaders = useTranslations('loaders')
  
  const { campaigns, scheduledPosts, refreshPosts, refreshData, currentWorkspace, campaignsLoading } = useWorkspace()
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
  const lastSavedStateRef = React.useRef<string>('')
  const lastAttemptedStateRef = React.useRef<string>('')
  const [, setIsAutoSavingDecisions] = React.useState(false)
  const [, setIsDecisionsSaved] = React.useState(false)
  const decisionsAutosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const lastSavedDecisionsRef = React.useRef<string>('')
  const isUploadingMediaRef = React.useRef(false)
  const isSavingMediaRef = React.useRef(false)
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [editPlatforms, setEditPlatforms] = React.useState<string[]>([])
  const [bulkActionDialog, setBulkActionDialog] = React.useState<{ open: boolean; action: 'approve' | 'discard' | 'clear'; count: number }>({ open: false, action: 'approve', count: 0 })
  // Track selected platform for viewing platform-specific text (key: postId, value: platform name)
  const [selectedPlatformForView, setSelectedPlatformForView] = React.useState<Map<string, string>>(new Map())
  // Preview mode state
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null) // null = calendar, string = post ID
  const [isGeneratingAI] = React.useState<Map<string, boolean>>(new Map()) // Post ID -> is generating
  const [refinementModes] = React.useState<Map<string, 'text' | 'image'>>(new Map()) // Post ID -> refinement mode
  const [textSuggestions, setTextSuggestions] = React.useState<Map<string, { original: string, refined: string, chunks: TextChunk[], platformKey?: string }>>(new Map()) // Post ID -> text suggestions with diff chunks
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('summary')
  
  // Convert Map to serializable format to force React to track changes
  const textSuggestionsSerialized = React.useMemo(() => {
    return JSON.stringify(Array.from(textSuggestions.entries()).map(([id, data]) => ({
      id,
      chunks: data.chunks.map(c => ({ id: c.id, type: c.type, accepted: c.accepted }))
    })))
  }, [textSuggestions])

  
  const campaign = campaigns.find(c => c.id === campaignId)
  
  // Track if plan fetch is in progress to prevent duplicate calls (React StrictMode)
  const planFetchControllerRef = React.useRef<AbortController | null>(null)
  const fetchingCampaignIdRef = React.useRef<string | null>(null)
  
  // Fetch plan to get post specifications
  React.useEffect(() => {
    if (!campaignId) return
    
    // Wait for campaigns to load before making decision
    if (campaignsLoading) return
    
    // Prevent duplicate calls for the same campaignId (handles React StrictMode double-invoke)
    // Check this early, before any early returns, to prevent StrictMode from causing duplicate calls
    if (fetchingCampaignIdRef.current === campaignId) {
      return
    }
    
    // Skip fetching plan if review is already completed or plan is approved
    // The plan API returns 403 when planApprovedAt is set, and we have fallback
    // data stored directly on posts, so this fetch is unnecessary in those cases
    if (campaign?.reviewCompletedAt || (campaign && campaign.status !== 'in_review')) {
      // Mark as "handled" to prevent StrictMode from retrying
      fetchingCampaignIdRef.current = campaignId
      return
    }
    
    // If campaign doesn't exist yet (still loading or not found), don't fetch
    // But mark as handled to prevent StrictMode from retrying
    if (!campaign) {
      fetchingCampaignIdRef.current = campaignId
      return
    }
    
    // Cancel any pending request for a different campaignId
    if (planFetchControllerRef.current) {
      planFetchControllerRef.current.abort()
    }
    
    // Mark this campaignId as being fetched
    fetchingCampaignIdRef.current = campaignId
    
    const fetchPlan = async () => {
      // Create new AbortController for this request
      const abortController = new AbortController()
      planFetchControllerRef.current = abortController
      
      try {
        const token = await user?.getIdToken()
        const response = await fetch(`/api/campaigns/${campaignId}/plan`, {
          signal: abortController.signal,
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
        
        // Check if request was aborted
        if (abortController.signal.aborted) return
        
        if (response.ok) {
          // Plan data fetched but not stored (plan state removed as unused)
          await response.json()
        }
        // Silently handle errors - plan might not exist yet or might be approved
      } catch (error) {
        // Ignore abort errors
        if (error instanceof Error && error.name === 'AbortError') {
          return
        }
        console.error('Error fetching plan:', error)
      } finally {
        // Clear controller ref only if this was the current request
        if (planFetchControllerRef.current === abortController) {
          planFetchControllerRef.current = null
        }
        // Don't clear fetchingCampaignIdRef here - keep it set to prevent duplicate calls
        // It will be cleared when campaignId changes (in cleanup)
      }
    }
    
    fetchPlan()
    
    // Cleanup: abort request if component unmounts or campaignId changes
    return () => {
      // Only abort and clear refs if campaignId is actually changing (not just StrictMode cleanup)
      if (fetchingCampaignIdRef.current !== campaignId) {
        if (planFetchControllerRef.current) {
          planFetchControllerRef.current.abort()
          planFetchControllerRef.current = null
        }
        fetchingCampaignIdRef.current = null
      }
    }
  }, [campaignId, campaign, campaignsLoading, user])
  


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


  // Initialize selection to first post if available, otherwise calendar
  React.useEffect(() => {
    if (selectedPostId === null && reviewPosts.length > 0) {
      setSelectedPostId(reviewPosts[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewPostIds]) // Use stable post IDs instead of length
  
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
    const currentState = JSON.stringify({
      content: editContent,
      date: editDate,
      time: editTime,
      platforms: editPlatforms.sort(),
      keptMediaUrls: keptMediaUrls, // Preserve order for media URLs
      newMediaFilesCount: newMediaFiles.length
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
      if (editPlatforms.length === 0) {
        // Don't show error toast for autosave, just skip
        setIsAutoSaving(false)
        return
      }

      // Validate platforms that require media have media attached
      const allMediaUrls = [...keptMediaUrls]
      const allMediaFiles = [...newMediaFiles]
      
      for (const platformOrId of editPlatforms) {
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

      // If post has platform-specific texts, update the text for the currently selected platform
      let platformTexts: Record<string, string> | undefined
      if (editingPost.platformTexts && Object.keys(editingPost.platformTexts).length > 0) {
        const selectedValue = selectedPlatformForView.get(editingPost.id)
        if (selectedValue) {
          // Check if it's an account ID or platform key
          const account = socialAccounts.find(acc => acc.id === selectedValue)
          const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
          platformTexts = { ...editingPost.platformTexts }
          platformTexts[platformKey] = editContent.trim()
        }
      }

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
          platforms: editPlatforms,
          platformTexts: platformTexts,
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
          platforms: editPlatforms.sort(),
          keptMediaUrls: finalKeptMediaUrls, // Preserve order for media URLs
          newMediaFilesCount: 0
        })
        lastSavedStateRef.current = savedState
        // Also update lastAttemptedStateRef to match, so we don't retry unnecessarily
        lastAttemptedStateRef.current = savedState
        
        // Ensure keptMediaUrls state is updated before refreshing to prevent race condition
        // This ensures the effect doesn't reset keptMediaUrls to old values
        setKeptMediaUrls(finalKeptMediaUrls)
        
        await refreshPosts()
        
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
  }, [editingPost, editContent, editDate, editTime, editPlatforms, keptMediaUrls, newMediaFiles, user, workspaceId, refreshPosts, selectedPlatformForView, socialAccounts, canSelectPlatform])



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
        return
      }
      
      // Only initialize if not already editing this post
      if (editingPost?.id !== selectedPost.id) {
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
            const newMap = new Map(prev)
            newMap.set(selectedPost.id, defaultSelection)
            return newMap
          })
        }
        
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
        setKeptMediaUrls(selectedPost.content.mediaUrls || [])
        setNewMediaFiles([])
        setIsSaved(false)
        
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
  }, [selectedPost?.id, selectedPost?.content.mediaUrls, socialAccounts.length, reviewDecisionsSerialized])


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
  React.useEffect(() => {
    if (!editingPost || !editingPost.platformTexts) return
    
    const selectedValue = selectedPlatformForView.get(editingPost.id)
    if (selectedValue) {
      // Check if it's an account ID or platform key
      const account = socialAccounts.find(acc => acc.id === selectedValue)
      const platformKey = account ? account.platform.toLowerCase() : selectedValue.toLowerCase()
      if (editingPost.platformTexts[platformKey]) {
        const platformText = editingPost.platformTexts[platformKey]
        
        // Always update to platform-specific text when platform selection changes
        // This allows users to switch between platform texts while editing
        setEditContent(platformText)
      }
    }
  }, [selectedPlatformForView, editingPost?.id, editingPost?.platformTexts, buildEditableText]) // eslint-disable-line react-hooks/exhaustive-deps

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
    const pendingReview = reviewPosts.filter(post => !reviewDecisions.has(post.id) && post.status === 'draft').length
    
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
    
    return {
      totalPosts,
      approvedPosts,
      draftPostsCount,
      discardedPosts,
      pendingReview,
      scheduledPostsCount,
      platformCounts: Array.from(platformCounts.entries()).map(([platform, count]) => ({ platform, count })),
      dateRange: { minDate, maxDate, daysSpan },
      postsWithMedia,
      postsWithoutMedia,
      avgPostsPerDay,
      avgCharactersPerPost,
      totalPublications,
      completionRate: totalPosts > 0 ? Math.round((approvedPosts / totalPosts) * 100) : 0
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
        
        // Show success message
        toast.success(data.message || tToasts('reviewCompleted'))
        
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
  const handlePostSelect = React.useCallback((postId: string | null) => {
    setSelectedPostId(postId)
    if (postId) {
      setCurrentView('post')
    }
  }, [])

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
                className="bg-red-600 hover:bg-red-700 text-white"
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
                className="bg-palette-dark hover:bg-palette-dark/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white"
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
      {/* Use different wrappers based on current view */}
      {(currentView === 'summary' || currentView === 'calendar') ? (
        <div className="max-w-7xl mx-auto px-6 md:px-8 pt-6 md:pt-8 pb-0">
        {/* Summary View */}
        {currentView === 'summary' && (
          <div className="flex flex-col items-center w-full">
            <div className="w-full max-w-6xl space-y-6">
              {/* Page Title */}
              <div className="mb-2">
                <h1 className="text-3xl font-bold text-palette-navy dark:text-palette-cream">{t('summaryTitle')}</h1>
                <p className="text-gray-600 dark:text-palette-cream/70 mt-1">
                  {campaign?.name && `${campaign.name} • `}
                  {t('overview')}
                </p>
              </div>
              
              {/* High-Level Scorecards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Total Posts */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1">{tSummary('totalPosts')}</p>
                        <p className="text-3xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPosts}</p>
                      </div>
                      <div className="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                        <FileText className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Approved Posts */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1">{tSummary('approved')}</p>
                        <p className="text-3xl font-bold text-green-600 dark:text-green-400">{summaryMetrics.approvedPosts}</p>
                        <p className="text-xs text-gray-500 dark:text-palette-cream/70 mt-1">{tSummary('complete', { percent: summaryMetrics.completionRate })}</p>
                      </div>
                      <div className="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
                        <CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Pending Review */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1">Pending Review</p>
                        <p className="text-3xl font-bold text-amber-600 dark:text-blue-400">{summaryMetrics.pendingReview}</p>
                        <p className="text-xs text-gray-500 dark:text-palette-cream/70 mt-1">{summaryMetrics.draftPostsCount} drafts</p>
                      </div>
                      <div className="p-3 bg-amber-100 dark:bg-blue-900/30 rounded-lg">
                        <Clock className="h-6 w-6 text-amber-600 dark:text-blue-400" />
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Discarded Posts */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1">{tSummary('discarded')}</p>
                        <p className="text-3xl font-bold text-red-600 dark:text-red-400">{summaryMetrics.discardedPosts}</p>
                      </div>
                      <div className="p-3 bg-red-100 dark:bg-red-900/30 rounded-lg">
                        <XCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Additional Metrics Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Date Range */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <CalendarIcon className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">{tSummary('dateRange')}</p>
                      </div>
                    </div>
                    {summaryMetrics.dateRange.minDate && summaryMetrics.dateRange.maxDate ? (
                      <div>
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">
                          {summaryMetrics.dateRange.minDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })} - {summaryMetrics.dateRange.maxDate.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })}
                        </p>
                        <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">{summaryMetrics.dateRange.daysSpan === 1 ? tSummary('days', { count: summaryMetrics.dateRange.daysSpan }) : tSummary('daysPlural', { count: summaryMetrics.dateRange.daysSpan })}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-2">{tSummary('avgPostsPerDay', { count: summaryMetrics.avgPostsPerDay })}</p>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 dark:text-palette-cream/70">{tSummary('noDatesScheduled')}</p>
                    )}
                  </CardContent>
                </Card>

                {/* Posts with Media */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <ImageIcon className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">Media Coverage</p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-baseline gap-2">
                        <p className="text-3xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithMedia}</p>
                        <p className="text-sm text-gray-500 dark:text-palette-cream/70">{tSummary('withMedia')}</p>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <p className="text-lg font-semibold text-gray-600 dark:text-palette-cream/70">{summaryMetrics.postsWithoutMedia}</p>
                        <p className="text-xs text-gray-500 dark:text-palette-cream/70">{tSummary('withoutMedia')}</p>
                      </div>
                      <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-1">
                        {tSummary('percentWithMedia', { percent: summaryMetrics.totalPosts > 0 
                          ? Math.round((summaryMetrics.postsWithMedia / summaryMetrics.totalPosts) * 100) 
                          : 0 })}
                      </p>
                    </div>
                  </CardContent>
                </Card>

                {/* Total Publications */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Users className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">{tSummary('totalPublications')}</p>
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPublications}</p>
                    <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">
                      {summaryMetrics.totalPosts === 1 ? tSummary('acrossPosts', { count: summaryMetrics.totalPosts }) : tSummary('acrossPostsPlural', { count: summaryMetrics.totalPosts })}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-2">
                      {tSummary('avgPlatformsPerPost', { count: summaryMetrics.totalPosts > 0 ? (summaryMetrics.totalPublications / summaryMetrics.totalPosts).toFixed(1) : '0' })}
                    </p>
                  </CardContent>
                </Card>
              </div>

              {/* Detailed Metrics Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Platform Distribution */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Users className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">Platforms</p>
                      </div>
                    </div>
                    {summaryMetrics.platformCounts.length > 0 ? (
                      <div className="space-y-2">
                        {summaryMetrics.platformCounts.map(({ platform, count }) => (
                          <div key={platform} className="flex items-center justify-between">
                            <span className="text-sm text-gray-600 dark:text-palette-cream/70 capitalize">{platform}</span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{count}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 dark:text-palette-cream/70">No platforms assigned</p>
                    )}
                  </CardContent>
                </Card>

                {/* Average Characters */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <FileText className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">{tSummary('avgCharacters')}</p>
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.avgCharactersPerPost.toLocaleString()}</p>
                    <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-2">{tSummary('perPost')}</p>
                  </CardContent>
                </Card>

                {/* Scheduled Posts */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Clock className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">{tSummary('scheduled')}</p>
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-blue-600 dark:text-blue-400">{summaryMetrics.scheduledPostsCount}</p>
                    <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-2">{tSummary('alreadyScheduled')}</p>
                  </CardContent>
                </Card>

                {/* Completion Rate */}
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-5 w-5 text-gray-600 dark:text-palette-cream/70" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-palette-cream">Progress</p>
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-green-600 dark:text-green-400">{summaryMetrics.completionRate}%</p>
                    <p className="text-xs text-gray-400 dark:text-palette-cream/50 mt-2">review complete</p>
                  </CardContent>
                </Card>
              </div>

              {/* Campaign Info */}
              {campaign && (
                <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900 dark:text-palette-cream">Campaign Details</CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">Campaign Name</p>
                        <p className="text-base font-semibold text-gray-900 dark:text-palette-cream">{campaign.name}</p>
                      </div>
                      {campaign.description && (
                        <div>
                          <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">Description</p>
                          <p className="text-base text-gray-700 dark:text-palette-cream leading-relaxed">{campaign.description}</p>
                        </div>
                      )}
                      {campaign.startDate && (
                        <div>
                          <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">Start Date</p>
                          <p className="text-base text-gray-700 dark:text-palette-cream">
                            {new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
                          </p>
                        </div>
                      )}
                      {campaign.endDate && (
                        <div>
                          <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">End Date</p>
                          <p className="text-base text-gray-700 dark:text-palette-cream">
                            {new Date(campaign.endDate).toLocaleDateString(locale, { month: 'long', day: 'numeric', year: 'numeric' })}
                          </p>
                        </div>
                      )}
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">Campaign Duration</p>
                        <p className="text-base text-gray-700 dark:text-palette-cream">
                          {campaign.startDate && campaign.endDate ? (
                            (() => {
                              const start = new Date(campaign.startDate)
                              const end = new Date(campaign.endDate)
                              const days = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1
                              return `${days} day${days !== 1 ? 's' : ''}`
                            })()
                          ) : 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-sm text-gray-600 dark:text-palette-cream/70 mb-1 font-medium">Post Schedule</p>
                        <p className="text-base text-gray-700 dark:text-palette-cream">
                          {summaryMetrics.dateRange.daysSpan > 0 
                            ? `${summaryMetrics.totalPosts} posts over ${summaryMetrics.dateRange.daysSpan} day${summaryMetrics.dateRange.daysSpan !== 1 ? 's' : ''}`
                            : 'No posts scheduled'}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}

        {/* Calendar View */}
        {currentView === 'calendar' && (
          <div className="mb-6 w-full">
            {/* Page Title */}
            <div className="mb-6">
              <h1 className="text-3xl font-bold text-palette-navy dark:text-palette-cream">{tCalendar('title')}</h1>
              <p className="text-gray-600 dark:text-palette-cream/70 mt-1">
                {campaign?.name && `${campaign.name} • `}
                Schedule overview and post timeline
              </p>
            </div>
            
            <ScheduleOverviewCalendar 
              posts={scheduledPosts} 
              campaigns={campaigns}
              campaignId={campaignId}
              locale={locale}
              onOpenPost={(p) => {
                // Also select the post in sidebar
                const postIndex = reviewPosts.findIndex(post => post.id === p.id)
                if (postIndex >= 0) {
                  handlePostSelect(p.id)
                }
              }}
              className="mt-6 mb-6" 
            />
          </div>
        )}
        </div>
      ) : null}
      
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

      {/* Fixed Finish Review Button - Bottom Right (shown in all views) */}
      {allPostsResolved && draftPosts.length > 0 && (
        <FixedActionButton
          onClick={handleFinishReview}
          disabled={isFinishingReview}
          loading={isFinishingReview}
          icon={<CheckCheck className="h-6 w-6" />}
          title="Finish review and process all decisions"
          className="bg-gradient-to-r from-green-600 to-green-700 hover:from-green-700 hover:to-green-800 text-white"
        >
          {isFinishingReview ? 'Processing...' : `Finish Review (${pendingDecisionsCount} decision${pendingDecisionsCount === 1 ? '' : 's'})`}
        </FixedActionButton>
      )}
      </div>
    </div>
  )
}


