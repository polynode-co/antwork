'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  CheckCircle2,
  Edit,
  Clock,
  Sparkles,
  CheckCheck,
  Eye,
  Loader2,
  XCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Layout,
  Palette,
  Target,
  MessageSquare,
  Ruler
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { renderBoldText, canEditOrDeletePost as canEditOrDeletePostUtil } from '@/lib/utils'
import { PostHoverPreviewWrapper } from '@/components/posts/post-hover-preview'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MultiPlatformPreview } from '@/components/posts/multi-platform-preview'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MediaPreviewDialog } from '@/components/posts/media-preview-dialog'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from '@/components/ui/carousel'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { XPreview, LinkedInPreview, FacebookPreview, ThreadsPreview, RedditPreview, InstagramPreview, YouTubePreview, PinterestPreview, TikTokPreview } from '@/components/posts/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/platform-previews/mobile-phone-frame'
import { MediaFile } from '@/components/ui/media-upload'
import { StorageService } from '@/services/storage-service'
import { 
  validateMediaForPlatform,
  validateImageDimensions,
  getPlatformSpecs,
  type MediaType,
} from '@/lib/platforms/client'
import Image from 'next/image'
import { Image as ImageIcon, X as XIcon,   Play, Plus } from 'lucide-react'

// Small monthly calendar showing expected publish dates
function ScheduleOverviewCalendar({ posts, campaigns, campaignId, className = '', onOpenPost }: { posts: ScheduledPost[]; campaigns: Campaign[]; campaignId: string; className?: string; onOpenPost: (post: ScheduledPost) => void }) {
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

  const monthLabel = monthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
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
    <Card className={`border-none bg-transparent shadow-none ${className}`}>
      <CardHeader className="py-3">
        <CardTitle className="text-base text-palette-navy flex items-center justify-between">
          <button aria-label="Previous month" onClick={goPrev} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>{monthLabel}</span>
          <button aria-label="Next month" onClick={goNext} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronRight className="h-4 w-4" />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 pb-4">
        <div className="grid grid-cols-7 text-xs text-gray-600 mb-2">
          {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
            <div key={d} className="text-center py-1 font-medium">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0 border-t border-gray-300">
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
                    className={`h-16 border-b ${rightBorder} border-gray-300 bg-transparent flex flex-col items-center justify-between p-1 ${isToday ? 'ring-1 ring-palette-gold' : ''}`}
                  >
                    <div className="self-start text-[10px] text-gray-500">{cell.day || ''}</div>
                    {dayPosts.length > 0 ? (
                      <div className="flex items-center justify-center gap-1 flex-wrap">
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
                                className={`h-2.5 w-2.5 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition`}
                              />
                            </PostHoverPreviewWrapper>
                          )
                        })}
                        {dayPosts.length > 8 && (
                          <span className="text-[10px] text-gray-600 ml-1">+{dayPosts.length - 8}</span>
                        )}
                      </div>
                    ) : <div />}
                  </div>
                )
              })}
            </React.Fragment>
          ))}
        </div>
        
        {/* Legend */}
        {campaignsWithPosts.campaigns.length > 0 || campaignsWithPosts.hasNoCampaignPosts ? (
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4 border-t border-gray-200">
            {campaignsWithPosts.campaigns.map(campaign => (
              <div key={campaign.id} className="flex items-center gap-1.5">
                <div className={`h-2.5 w-2.5 rounded-full shadow ${campaignColors.get(campaign.id) || 'bg-gray-400'}`} />
                <span className="text-xs text-gray-700 font-medium">{campaign.name}</span>
              </div>
            ))}
            {campaignsWithPosts.hasNoCampaignPosts && (
              <div className="flex items-center gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full shadow bg-gray-400" />
                <span className="text-xs text-gray-700 font-medium">No Campaign</span>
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
  
  const { campaigns, scheduledPosts, refreshPosts, refreshData, currentWorkspace, campaignsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  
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
  const [isSavingEdit, setIsSavingEdit] = React.useState(false)
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [editPlatforms, setEditPlatforms] = React.useState<string[]>([])
  const [showAvailablePlatforms, setShowAvailablePlatforms] = React.useState(false)
  const [selectedAvailablePlatforms, setSelectedAvailablePlatforms] = React.useState<string[]>([])
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [previewPost, setPreviewPost] = React.useState<ScheduledPost | null>(null)
  const [selectedMediaUrls, setSelectedMediaUrls] = React.useState<string[] | null>(null)
  const [selectedMediaIndex, setSelectedMediaIndex] = React.useState<number>(0)
  const [plan, setPlan] = React.useState<{
    posts?: Array<{
      scheduledFor: string;
      suggestedTime?: string;
      postStructure?: string | string[];
      theme?: string | string[];
      primaryPurpose?: string | string[];
      toneOfVoice?: string | string[];
      length?: string;
      format?: string | string[];
      targetAudience?: string | string[];
      includeHashtags?: boolean;
    }>;
  } | null>(null)
  
  // Preview mode state
  const [previewMode, setPreviewMode] = React.useState(false) // true = Preview All, false = Review All
  const [collapsedPosts, setCollapsedPosts] = React.useState<Set<string>>(new Set()) // Posts with collapsed edit box
  const [previewTheme, setPreviewTheme] = React.useState<'light' | 'dark'>('light')
  const [selectedPlatforms, setSelectedPlatforms] = React.useState<Map<string, string>>(new Map()) // Post ID -> selected platform
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>()
  const [currentSlide, setCurrentSlide] = React.useState(0)
  
  const campaign = campaigns.find(c => c.id === campaignId)
  
  // Track carousel slide changes
  React.useEffect(() => {
    if (!carouselApi) return

    setCurrentSlide(carouselApi.selectedScrollSnap())

    const onSelect = () => {
      setCurrentSlide(carouselApi.selectedScrollSnap())
    }

    carouselApi.on('select', onSelect)

    return () => {
      carouselApi.off('select', onSelect)
    }
  }, [carouselApi])
  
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
        const response = await fetch(`/api/campaigns/${campaignId}/plan`, {
          signal: abortController.signal
        })
        
        // Check if request was aborted
        if (abortController.signal.aborted) return
        
        if (response.ok) {
          const data = await response.json()
          if (data.plan && data.plan.posts) {
            setPlan(data.plan)
          }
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
  }, [campaignId, campaign, campaignsLoading])
  
  // Helper function to get account for a platform or account ID
  const getAccountForPlatform = (platformOrId: string) => {
    // First check if it's an account ID
    const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
    if (accountById) {
      return accountById
    }
    // Otherwise, treat it as a platform name
    return socialAccounts.find(account => account.platform === platformOrId && account.isActive)
  }

  // Helper function to render a single mobile preview with platform switching
  const renderSingleMobilePreview = (post: ScheduledPost) => {
    // Get the currently selected account for this post, default to first account/platform
    const currentPlatformOrId = selectedPlatforms.get(post.id) || post.platforms[0]
    const account = getAccountForPlatform(currentPlatformOrId)
    
    if (!account) {
      return (
        <div className="text-sm text-gray-500 p-4 bg-gray-50 rounded-lg border border-gray-200">
          No active account found
        </div>
      )
    }

    // Create media types mapping for preview
    const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
    if (post.content?.mediaUrls) {
      post.content.mediaUrls.forEach(url => {
        // Determine media type from URL/file extension
        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
        
        let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
        
        if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)) {
          mediaType = 'image'
        } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
          mediaType = 'video'
        } else if (/\.pdf$/i.test(path)) {
          mediaType = 'pdf'
        } else {
          const urlLower = url.toLowerCase()
          if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)) {
            mediaType = 'image'
          } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)) {
            mediaType = 'video'
          } else if (/\.pdf$/i.test(urlLower)) {
            mediaType = 'pdf'
          }
        }
        
        mediaTypesMap.set(url, mediaType)
      })
    }

    const renderContent = () => {
      const platform = account.platform
      switch (platform) {
        case 'x':
          return <XPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'linkedin':
          return <LinkedInPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'facebook':
          return <FacebookPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'threads':
          return <ThreadsPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'reddit':
          return <RedditPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'instagram':
          return <InstagramPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'youtube':
          return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'pinterest':
          return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'tiktok':
          return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        default:
          // All supported platforms should have dedicated previews
          console.warn(`No preview component found for platform: ${platform}`)
          return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
      }
    }

    // Get all accounts for all platforms/account IDs in this post (for platform switching)
    // Handle both account IDs and platform names, ensuring all accounts are included
    const accountMap = new Map<string, SocialAccount>()
    post.platforms.forEach(platformOrId => {
      // First try to find by account ID
      const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
      if (accountById) {
        accountMap.set(accountById.id, accountById)
      } else {
        // If not found by ID, it might be a platform name
        // Find ALL accounts for this platform (not just the first one)
        const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
        accountsForPlatform.forEach(account => {
          accountMap.set(account.id, account)
        })
      }
    })
    const allPlatformAccounts = Array.from(accountMap.values())

    const handleToggleTheme = () => {
      setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')
    }

    const handlePlatformChange = (newAccount: typeof account) => {
      setSelectedPlatforms(prev => {
        const updated = new Map(prev)
        updated.set(post.id, newAccount.platform)
        return updated
      })
    }

    return (
      <MobilePhoneFrame
        currentAccount={account}
        selectedAccounts={allPlatformAccounts.length > 1 ? allPlatformAccounts : []}
        hideSidebar={allPlatformAccounts.length <= 1}
        hideThemeToggle={false}
        theme={previewTheme}
        toggleTheme={handleToggleTheme}
        onPlatformChange={handlePlatformChange}
      >
        {renderContent()}
      </MobilePhoneFrame>
    )
  }

  // Helper function to toggle post collapse
  const togglePostCollapse = (postId: string) => {
    const newCollapsed = new Set(collapsedPosts)
    if (newCollapsed.has(postId)) {
      newCollapsed.delete(postId)
    } else {
      newCollapsed.add(postId)
    }
    setCollapsedPosts(newCollapsed)
  }

  // Helper function to match a post to a plan entry
  const getPostPlanDetails = (post: ScheduledPost) => {
    // First, try to get plan details from the fetched plan
    if (plan && plan.posts && plan.posts.length > 0) {
      // Match by scheduled date/time (within 2 hours tolerance)
      const postDate = new Date(post.scheduledFor)
      const postTime = postDate.getHours() * 60 + postDate.getMinutes()
      
      const matchedPlanPost = plan.posts.find((planPost: {
        scheduledFor: string;
        suggestedTime?: string;
        postStructure?: string | string[];
        theme?: string | string[];
        primaryPurpose?: string | string[];
        toneOfVoice?: string | string[];
        length?: string;
        format?: string | string[];
        targetAudience?: string | string[];
        includeHashtags?: boolean;
      }) => {
        const planDate = new Date(planPost.scheduledFor)
        if (planPost.suggestedTime) {
          const [hours, minutes] = planPost.suggestedTime.split(':')
          planDate.setHours(parseInt(hours || '9'), parseInt(minutes || '0'), 0, 0)
        }
        const planTime = planDate.getHours() * 60 + planDate.getMinutes()
        
        // Match if same date and time is within 2 hours (more flexible matching)
        const sameDate = planDate.toDateString() === postDate.toDateString()
        const timeDiff = Math.abs(planTime - postTime)
        return sameDate && timeDiff <= 120 // 2 hours tolerance
      })
      
      if (matchedPlanPost) {
        return matchedPlanPost
      }
    }
    
    // Fallback: Check if post has plan data stored directly (from when it was generated)
    // This handles cases where plan might not be available but post has the metadata
    if (post.primaryPurpose || post.postStructure || post.theme || post.toneOfVoice) {
      return {
        primaryPurpose: post.primaryPurpose ? (typeof post.primaryPurpose === 'string' ? [post.primaryPurpose] : [post.primaryPurpose]) : undefined,
        postStructure: post.postStructure ? (typeof post.postStructure === 'string' ? [post.postStructure] : [post.postStructure]) : undefined,
        theme: post.theme ? (typeof post.theme === 'string' ? [post.theme] : [post.theme]) : undefined,
        toneOfVoice: post.toneOfVoice ? (typeof post.toneOfVoice === 'string' ? [post.toneOfVoice] : [post.toneOfVoice]) : undefined,
      }
    }
    
    return null
  }
  
  // Check if review has already been completed - redirect if so (without toast)
  React.useEffect(() => {
    if (campaign && campaign.reviewCompletedAt) {
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    }
  }, [campaign, campaignId, workspaceId, router])
  
  // Show both draft and scheduled posts (drafts are pending, scheduled are approved)
  const reviewPosts = scheduledPosts
    .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
    .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  
  const draftPosts = reviewPosts.filter(post => post.status === 'draft')
  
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

  // Save review decisions to localStorage whenever they change
  React.useEffect(() => {
    try {
      if (reviewDecisions.size > 0) {
        const serializable = Object.fromEntries(reviewDecisions)
        localStorage.setItem(storageKey, JSON.stringify(serializable))
      } else {
        // Remove from localStorage if no decisions
        localStorage.removeItem(storageKey)
      }
    } catch (error) {
      console.error('Error saving review decisions:', error)
    }
  }, [reviewDecisions, storageKey])

  // Refresh posts on mount to get latest draft posts
  React.useEffect(() => {
    refreshPosts()
  }, [refreshPosts])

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

  const handleSelectAll = () => {
    // Only select draft posts (not already approved)
    if (selectedPosts.size === draftPosts.length) {
      setSelectedPosts(new Set())
    } else {
      setSelectedPosts(new Set(draftPosts.map(post => post.id)))
    }
  }
  
  // Check if a post has a review decision
  const getPostReviewDecision = (postId: string): 'approve' | 'draft' | 'discard' | null => {
    return reviewDecisions.get(postId) || null
  }
  
  // Check if a post is marked for approval
  const isPostMarkedForApproval = (postId: string) => {
    return reviewDecisions.get(postId) === 'approve'
  }
  
  // Check if a post is marked to save as draft
  const isPostMarkedAsDraft = (postId: string) => {
    return reviewDecisions.get(postId) === 'draft'
  }
  
  // Check if a post is marked for discard
  const isPostMarkedForDiscard = (postId: string) => {
    return reviewDecisions.get(postId) === 'discard'
  }

  const handleMarkPostForApproval = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'approve')
    setReviewDecisions(newDecisions)
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
  }

  const handleMarkPostAsDraft = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'draft')
    setReviewDecisions(newDecisions)
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
  }

  const handleMarkPostForDiscard = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.set(postId, 'discard')
    setReviewDecisions(newDecisions)
    
    // Remove from selected
    const newSelected = new Set(selectedPosts)
    newSelected.delete(postId)
    setSelectedPosts(newSelected)
  }

  const handleClearDecision = (postId: string) => {
    const newDecisions = new Map(reviewDecisions)
    newDecisions.delete(postId)
    setReviewDecisions(newDecisions)
  }

  const handleMarkSelectedForApproval = () => {
    if (selectedPosts.size === 0) {
      toast.error('Please select at least one post')
      return
    }

    const selectedCount = selectedPosts.size
    const newDecisions = new Map(reviewDecisions)
    selectedPosts.forEach(postId => {
      newDecisions.set(postId, 'approve')
    })
    setReviewDecisions(newDecisions)
    setSelectedPosts(new Set())
    
    toast.success(`Marked ${selectedCount} post(s) for approval`)
  }


  const handleMarkSelectedAsDraft = () => {
    if (selectedPosts.size === 0) {
      toast.error('Please select at least one post')
      return
    }

    const selectedCount = selectedPosts.size
    const newDecisions = new Map(reviewDecisions)
    selectedPosts.forEach(postId => {
      newDecisions.set(postId, 'draft')
    })
    setReviewDecisions(newDecisions)
    setSelectedPosts(new Set())
    
    toast.success(`Marked ${selectedCount} post(s) to save as draft`)
  }

  const handleMarkSelectedForDiscard = () => {
    if (selectedPosts.size === 0) {
      toast.error('Please select at least one post')
      return
    }

    const selectedCount = selectedPosts.size
    const newDecisions = new Map(reviewDecisions)
    selectedPosts.forEach(postId => {
      newDecisions.set(postId, 'discard')
    })
    setReviewDecisions(newDecisions)
    setSelectedPosts(new Set())
    
    toast.success(`Marked ${selectedCount} post(s) for discard`)
  }

  const handleFinishReview = async () => {
    if (reviewDecisions.size === 0) {
      toast.error('No review decisions to process')
      return
    }

    if (unresolvedPosts.length > 0) {
      toast.error(`Please resolve all posts before finishing review. ${unresolvedPosts.length} post${unresolvedPosts.length === 1 ? '' : 's'} still need${unresolvedPosts.length === 1 ? 's' : ''} a decision.`)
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
        headers: { 'Content-Type': 'application/json' },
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
        toast.success(data.message || 'Review completed successfully')
        
        // Redirect to campaign overview page
        router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
      } else {
        toast.error(data.error || 'Failed to finish review')
      }
    } catch (error) {
      console.error('Error finishing review:', error)
      toast.error('Failed to finish review')
    } finally {
      setIsFinishingReview(false)
    }
  }

  // Use the utility function to check if a post can be edited or deleted
  const canEditOrDeletePost = (post: ScheduledPost): boolean => {
    return canEditOrDeletePostUtil(post)
  }

  const handleEditPost = (post: ScheduledPost) => {
    if (!canEditOrDeletePost(post)) {
      toast.error('Cannot edit posts that have been published or failed')
      return
    }
    
    setEditingPost(post)
    setEditContent(post.content.text)
    setKeptMediaUrls(post.content.mediaUrls || [])
    setNewMediaFiles([])
    
    // Normalize platforms: convert platform names to account IDs
    // This ensures all accounts for a platform are included, not just one
    const normalizedPlatforms: string[] = []
    const accountIdSet = new Set<string>()
    
    post.platforms.forEach(platformOrId => {
      // First check if it's already an account ID
      const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
      if (accountById) {
        if (!accountIdSet.has(accountById.id)) {
          normalizedPlatforms.push(accountById.id)
          accountIdSet.add(accountById.id)
        }
      } else {
        // It's a platform name - add ALL accounts for this platform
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
    setShowAvailablePlatforms(false)
    setSelectedAvailablePlatforms([])
    
    const date = new Date(post.scheduledFor)
    const dateStr = date.toISOString().split('T')[0]
    const timeStr = date.toTimeString().slice(0, 5)
    
    setEditDate(dateStr)
    setEditTime(timeStr)
  }


  const handleSaveEdit = async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    setIsSavingEdit(true)
    try {
      // Validate at least one platform is selected
      if (editPlatforms.length === 0) {
        toast.error('At least one platform is required')
        setIsSavingEdit(false)
        return
      }
      
      // Combine date and time
      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      
      if (scheduledDateTime <= new Date()) {
        toast.error('Scheduled time must be in the future')
        setIsSavingEdit(false)
        return
      }

      // Upload new media files if any
      let newMediaUrls: string[] = []
      if (newMediaFiles.length > 0) {
        try {
          toast.info('Uploading new media files...')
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
            await fetch(`/api/workspace/${workspaceId}/media`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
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
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error('Failed to upload media files. Please try again.')
          setIsSavingEdit(false)
          return
        }
      }
      
      // Combine kept existing media with newly uploaded media
      const mediaUrls = [...keptMediaUrls, ...newMediaUrls]

      // Build content object
      const content: ScheduledPost['content'] = {
        text: editContent.trim()
      }

      if (mediaUrls.length > 0) {
        content.mediaUrls = mediaUrls
      }

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatforms,
          userId: user.uid
        })
      })

      if (response.ok) {
        toast.success('Post updated successfully')
        setEditingPost(null)
        setKeptMediaUrls([])
        setNewMediaFiles([])
        setEditPlatforms([])
        setShowAvailablePlatforms(false)
        setSelectedAvailablePlatforms([])
        await refreshPosts()
      } else {
        const data = await response.json()
        toast.error(data.error || 'Failed to update post')
      }
    } catch (error) {
      console.error('Error updating post:', error)
      toast.error('Failed to update post')
    } finally {
      setIsSavingEdit(false)
    }
  }

  if (reviewPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-palette-cream">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaign
          </Button>

          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mb-4">
                <CheckCircle2 className="h-8 w-8 text-green-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                No posts to review
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                There are no draft or scheduled posts for this campaign yet.
              </p>
              <Button 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              >
                View Campaign
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaign
          </Button>

          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-lg bg-palette-gold/10">
                  <Sparkles className="w-8 h-8 text-palette-gold" />
                </div>
                <div>
                  <h1 className="text-4xl font-bold text-palette-navy">Review & Approve Posts</h1>
                  <p className="text-lg text-palette-navy/70">
                    {campaign.name} • {reviewPosts.length} total posts
                    {unresolvedPosts.length > 0 && (
                      <span className="ml-2 px-2 py-1 bg-amber-100 text-amber-800 rounded text-sm font-medium">
                        {unresolvedPosts.length} unresolved
                      </span>
                    )}
                    {allPostsResolved && (
                      <span className="ml-2 px-2 py-1 bg-green-100 text-green-800 rounded text-sm font-medium">
                        All posts resolved - Ready to finish review
                      </span>
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mb-6 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handleSelectAll}
              className={`border-2 transition-all ${
                selectedPosts.size === draftPosts.length && draftPosts.length > 0
                  ? 'bg-palette-gold border-palette-gold text-palette-navy hover:bg-palette-gold/90'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <CheckCheck className={`h-4 w-4 mr-2 ${selectedPosts.size === draftPosts.length && draftPosts.length > 0 ? 'text-palette-navy' : 'text-gray-600'}`} />
              {selectedPosts.size > 0 
                ? `${selectedPosts.size} selected` 
                : 'Select All'}
            </Button>
            
            <Button
              variant="outline"
              onClick={() => setPreviewMode(!previewMode)}
              className={`border-2 transition-all ${
                previewMode
                  ? 'bg-blue-50 border-blue-300 text-blue-700 hover:bg-blue-100'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {previewMode ? (
                <>
                  <FileText className="h-4 w-4 mr-2" />
                  Review All
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4 mr-2" />
                  Preview All
                </>
              )}
            </Button>
          </div>
          
          <div className="flex gap-2 flex-wrap">
            {selectedPosts.size > 0 && (
              <>
                <Button
                  onClick={handleMarkSelectedForApproval}
                  className="bg-green-600 hover:bg-green-700 text-white"
                >
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Approve ({selectedPosts.size})
                </Button>
                <Button
                  onClick={handleMarkSelectedAsDraft}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  Draft ({selectedPosts.size})
                </Button>
                <Button
                  onClick={handleMarkSelectedForDiscard}
                  className="bg-red-600 hover:bg-red-700 text-white"
                >
                  <XCircle className="h-4 w-4 mr-2" />
                  Discard ({selectedPosts.size})
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Posts Carousel */}
        {reviewPosts.length > 0 && (
          <>
            {/* Dot Navigation */}
            <div className="flex items-center justify-center gap-2 px-12 pb-4">
              {reviewPosts.map((post, index) => {
                const decision = getPostReviewDecision(post.id)
                const isActive = currentSlide === index
                
                return (
                  <button
                    key={post.id}
                    onClick={() => carouselApi?.scrollTo(index)}
                    className={`relative flex items-center justify-center transition-all ${
                      isActive
                        ? 'h-8 w-8'
                        : 'h-2.5 w-2.5'
                    }`}
                    aria-label={`Go to post ${index + 1}`}
                  >
                    {decision === 'approve' ? (
                      <CheckCircle2 className={`${isActive ? 'h-6 w-6' : 'h-3 w-3'} text-green-600`} />
                    ) : decision === 'discard' ? (
                      <XCircle className={`${isActive ? 'h-6 w-6' : 'h-3 w-3'} text-red-600`} />
                    ) : decision === 'draft' ? (
                      <FileText className={`${isActive ? 'h-6 w-6' : 'h-3 w-3'} text-blue-600`} />
                    ) : (
                      <div className={`h-2.5 w-2.5 rounded-full transition-all ${
                        isActive
                          ? 'bg-palette-gold w-8 h-2.5'
                          : 'bg-gray-300 hover:bg-gray-400'
                      }`} />
                    )}
                  </button>
                )
              })}
            </div>
            
            <div className="relative w-full">
              <Carousel className="w-full" setApi={setCarouselApi}>
                <CarouselContent className="-ml-2 md:-ml-4">
                  {reviewPosts.map((post) => {
            const isSelected = selectedPosts.has(post.id)
            const decision = getPostReviewDecision(post.id)
            const isMarkedForApproval = isPostMarkedForApproval(post.id)
            const isMarkedAsDraft = isPostMarkedAsDraft(post.id)
            const isMarkedForDiscard = isPostMarkedForDiscard(post.id)
            const isCollapsed = collapsedPosts.has(post.id)
            
            // Only show draft posts that don't have a decision yet
            if (post.status === 'scheduled') {
              return null
            }
            
            // When collapsed or in preview mode, show just the previews without card wrapper
            if ((isCollapsed && !previewMode) || previewMode) {
              return (
                <CarouselItem key={post.id} className="pl-6 md:pl-8 pt-4 basis-full">
                  <div className="relative min-h-[600px]">
                  
                  {/* Show single mobile preview with platform switching */}
                  <div className="flex justify-center">
                    {renderSingleMobilePreview(post)}
                  </div>
                  </div>
                </CarouselItem>
              )
            }
            
            return (
              <CarouselItem key={post.id} className="pl-6 md:pl-8 pt-4 basis-full">
                <Card 
                  className={`border-gray-300 transition-all relative min-h-[600px] flex flex-col ${
                  isMarkedForApproval 
                    ? 'bg-green-50 border-green-300' 
                    : isMarkedAsDraft
                    ? 'bg-blue-50 border-blue-300'
                    : isMarkedForDiscard
                    ? 'bg-red-50 border-red-300'
                    : 'bg-white'
                }`}
              >
                
                {isSelected && (
                  <div className="absolute -top-2 -right-2 w-6 h-6 bg-palette-gold rounded-full border-2 border-white shadow-md flex items-center justify-center z-10">
                    <CheckCheck className="h-4 w-4 text-palette-navy" />
                  </div>
                )}
                <CardContent className="py-4">
                  <div className="flex items-start gap-4">
                    <button
                      onClick={() => {
                        const newSelected = new Set(selectedPosts)
                        if (isSelected) {
                          newSelected.delete(post.id)
                        } else {
                          newSelected.add(post.id)
                        }
                        setSelectedPosts(newSelected)
                      }}
                      className={`mt-1 w-6 h-6 rounded-full border-2 transition-all flex items-center justify-center ${
                        isSelected
                          ? 'bg-palette-gold border-palette-gold'
                          : 'bg-white border-gray-300 hover:border-palette-gold hover:bg-palette-gold/10'
                      }`}
                    >
                      {isSelected && (
                        <CheckCheck className="h-4 w-4 text-palette-navy" />
                      )}
                    </button>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          {/* Date - Show input when editing, otherwise show chip */}
                          {editingPost?.id === post.id ? (
                            <div className="relative">
                              <Calendar className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                              <Input
                                type="date"
                                value={editDate}
                                onChange={(e) => setEditDate(e.target.value)}
                                className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                                disabled={isSavingEdit}
                              />
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-sm rounded-full px-3 py-1 border bg-gray-100 text-gray-700 border-gray-200">
                              <Calendar className="h-4 w-4" />
                              <span>
                                {post.scheduledFor.toLocaleDateString('en-US', { 
                                  weekday: 'short',
                                  month: 'short', 
                                  day: 'numeric',
                                  year: 'numeric'
                                })}
                              </span>
                            </div>
                          )}

                          {/* Time - Show input when editing, otherwise show chip */}
                          {editingPost?.id === post.id ? (
                            <div className="relative">
                              <Clock className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                              <Input
                                type="time"
                                value={editTime}
                                onChange={(e) => setEditTime(e.target.value)}
                                className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                                disabled={isSavingEdit}
                              />
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 text-sm rounded-full px-3 py-1 border bg-gray-100 text-gray-700 border-gray-200">
                              <Clock className="h-4 w-4" />
                              <span>
                                {post.scheduledFor.toLocaleTimeString('en-US', { 
                                  hour: '2-digit', 
                                  minute: '2-digit' 
                                })}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Action bars - aligned to right */}
                        <div className="flex items-center gap-2">
                          {decision && (
                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium">
                              {isMarkedForApproval && (
                                <span className="text-green-700 bg-green-100 px-2 py-1 rounded-full">
                                  ✓ Marked for Approval
                                </span>
                              )}
                              {isMarkedAsDraft && (
                                <span className="text-blue-700 bg-blue-100 px-2 py-1 rounded-full">
                                  📝 Save as Draft
                                </span>
                              )}
                              {isMarkedForDiscard && (
                                <span className="text-red-700 bg-red-100 px-2 py-1 rounded-full">
                                  🗑️ Marked for Discard
                                </span>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleClearDecision(post.id)}
                                className="h-6 px-2 text-xs hover:bg-gray-200"
                              >
                                Clear
                              </Button>
                            </div>
                          )}
                          
                          {!decision && (
                            <TooltipProvider delayDuration={300}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    onClick={() => {
                                      // Collapse the card and show preview
                                      if (!isCollapsed) {
                                        togglePostCollapse(post.id)
                                      }
                                    }}
                                    className="border-gray-300 bg-white hover:bg-gray-50 h-9 w-9"
                                  >
                                    <Eye className="h-5 w-5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>Preview</p>
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    onClick={() => handleEditPost(post)}
                                    disabled={!canEditOrDeletePost(post)}
                                    className="border-gray-300 bg-white hover:bg-gray-50 h-9 w-9 disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    <Edit className="h-5 w-5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>{canEditOrDeletePost(post) ? 'Edit' : 'Cannot edit published or failed posts'}</p>
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    onClick={() => handleMarkPostForApproval(post.id)}
                                    className="bg-green-600 hover:bg-green-700 text-white h-9 w-9"
                                  >
                                    <CheckCircle2 className="h-5 w-5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>Approve</p>
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    onClick={() => handleMarkPostAsDraft(post.id)}
                                    className="bg-blue-600 hover:bg-blue-700 text-white h-9 w-9"
                                  >
                                    <FileText className="h-5 w-5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>Save as draft</p>
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="icon"
                                    onClick={() => handleMarkPostForDiscard(post.id)}
                                    className="bg-red-600 hover:bg-red-700 text-white h-9 w-9"
                                  >
                                    <XCircle className="h-5 w-5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>Discard</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                      </div>
                      
                      {/* Plan Specifications Labels - Below Date/Time */}
                      {(() => {
                        const planDetails = getPostPlanDetails(post)
                        if (!planDetails) return null
                        
                        // Check if we have any plan data to display
                        const hasAnyPlanData = 
                          planDetails.toneOfVoice || 
                          planDetails.postStructure || 
                          planDetails.primaryPurpose || 
                          planDetails.theme || 
                          ('format' in planDetails && planDetails.format) || 
                          ('targetAudience' in planDetails && planDetails.targetAudience) || 
                          ('includeHashtags' in planDetails && planDetails.includeHashtags !== undefined) ||
                          ('length' in planDetails && planDetails.length)
                        
                        if (!hasAnyPlanData) return null
                        
                        // Helper function to render chips for array values
                        const renderArrayChips = (
                          values: string[] | string | undefined,
                          icon: React.ReactNode,
                          colorScheme: 'orange' | 'purple' | 'blue' | 'green' | 'teal' | 'pink',
                          tooltipText: string
                        ) => {
                          if (!values) return null
                          const items = Array.isArray(values) ? values : [values]
                          
                          const colorClasses = {
                            orange: 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100 hover:border-orange-300',
                            purple: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100 hover:border-purple-300',
                            blue: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 hover:border-blue-300',
                            green: 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100 hover:border-green-300',
                            teal: 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100 hover:border-teal-300',
                            pink: 'bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100 hover:border-pink-300',
                          }
                          
                          return items.map((item, idx) => (
                            <TooltipProvider key={`${item}-${idx}`} delayDuration={200}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className={`px-2 py-1 ${colorClasses[colorScheme]} rounded text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-default`}>
                                    {icon}
                                    {item}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent className="bg-gray-800 text-white">
                                  <p>{tooltipText}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ))
                        }
                        
                        return (
                          <div className="flex flex-wrap gap-1.5 mb-3">
                            {/* Length */}
                            {'length' in planDetails && planDetails.length && (
                              <TooltipProvider delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="px-2 py-1 bg-indigo-50 text-indigo-700 rounded text-xs font-medium border border-indigo-200 flex items-center gap-1.5 hover:bg-indigo-100 hover:border-indigo-300 transition-colors cursor-default">
                                      <Ruler className="h-3 w-3" />
                                      {planDetails.length}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Length: The expected word count or paragraph length</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                            {/* Tone of Voice - Show all items */}
                            {renderArrayChips(
                              planDetails.toneOfVoice,
                              <MessageSquare className="h-3 w-3" />,
                              'orange',
                              'Tone of Voice: The style and personality of the communication'
                            )}
                            {/* Structure - Show all items */}
                            {renderArrayChips(
                              planDetails.postStructure,
                              <Layout className="h-3 w-3" />,
                              'purple',
                              'Post Structure: The format and flow of the post content'
                            )}
                            {/* Objective/Primary Purpose - Show all items */}
                            {renderArrayChips(
                              planDetails.primaryPurpose,
                              <Target className="h-3 w-3" />,
                              'blue',
                              'Primary Purpose: The main goal this post aims to achieve'
                            )}
                            {/* Theme - Show all items */}
                            {renderArrayChips(
                              planDetails.theme,
                              <Palette className="h-3 w-3" />,
                              'green',
                              'Theme: The main topic or subject of the post'
                            )}
                            {/* Format - Show all items */}
                            {'format' in planDetails && renderArrayChips(
                              planDetails.format,
                              <FileText className="h-3 w-3" />,
                              'teal',
                              'Format: The content format type'
                            )}
                            {/* Target Audience - Show all items */}
                            {'targetAudience' in planDetails && renderArrayChips(
                              planDetails.targetAudience,
                              <Target className="h-3 w-3" />,
                              'pink',
                              'Target Audience: The specific audience segment for this post'
                            )}
                            {/* Include Hashtags */}
                            {'includeHashtags' in planDetails && planDetails.includeHashtags !== undefined && (
                              <TooltipProvider delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className={`px-2 py-1 rounded text-xs font-medium border flex items-center gap-1.5 transition-colors cursor-default ${
                                      planDetails.includeHashtags
                                        ? 'bg-cyan-50 text-cyan-700 border-cyan-200 hover:bg-cyan-100 hover:border-cyan-300'
                                        : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100 hover:border-gray-300'
                                    }`}>
                                      <MessageSquare className="h-3 w-3" />
                                      {planDetails.includeHashtags ? 'Hashtags' : 'No Hashtags'}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Hashtags: {planDetails.includeHashtags ? 'Include hashtags in this post' : 'Do not include hashtags'}</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                          </div>
                        )
                      })()}
                      
                      {/* Show previews when in preview mode */}
                      {previewMode ? (
                        <div className="flex justify-center">
                          {renderSingleMobilePreview(post)}
                        </div>
                      ) : (
                        <>
                          {editingPost?.id === post.id ? (
                            <>
                              <Textarea
                                id={`content-${post.id}`}
                                value={editContent}
                                onChange={(e) => setEditContent(e.target.value)}
                                className="mb-3 text-palette-navy whitespace-pre-wrap resize-none border-0 bg-transparent p-0 focus:ring-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                                rows={Math.max(6, Math.ceil(editContent.split('\n').length * 1.5))}
                                style={{ 
                                  fontFamily: 'inherit',
                                  fontSize: 'inherit',
                                  lineHeight: 'inherit',
                                  boxShadow: 'none',
                                  overflow: 'hidden'
                                }}
                                ref={(el) => {
                                  if (el) {
                                    // Set initial height to match content after render
                                    requestAnimationFrame(() => {
                                      el.style.height = 'auto'
                                      el.style.height = `${el.scrollHeight}px`
                                    })
                                  }
                                }}
                                onInput={(e) => {
                                  const target = e.target as HTMLTextAreaElement
                                  target.style.height = 'auto'
                                  target.style.height = `${target.scrollHeight}px`
                                }}
                                autoFocus
                              />
                              
                              {/* Media Upload Section */}
                              <div className="mb-3">
                                <div className="text-sm text-gray-600 font-medium mb-2">
                                  Media Files
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {/* Existing Media Thumbnails */}
                                  {keptMediaUrls.map((url, index) => {
                                    // Determine media type from URL
                                    const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
                                    const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                    const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || url.includes('image')
                                    const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || url.includes('video')
                                    
                                    return (
                                      <div key={index} className="relative group">
                                        <div className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center">
                                          {isImage ? (
                                            (() => {
                                              // Check if it's already a proxy URL (old records)
                                              const isProxyUrl = url.includes('/api/image/proxy');
                                              // Check if it's a Firebase Storage URL
                                              const isFirebaseStorage = url.includes('firebasestorage.googleapis.com');
                                              
                                              let imageUrl: string;
                                              if (isProxyUrl) {
                                                // Old proxy URL - use as-is (proxy endpoint will handle nested URLs)
                                                imageUrl = url.startsWith('http') ? url : `/${url}`;
                                              } else if (isFirebaseStorage) {
                                                // Direct Firebase Storage URL - wrap in proxy
                                                imageUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`;
                                              } else {
                                                // Other URL - use as-is
                                                imageUrl = url;
                                              }
                                              
                                              return (
                                                <Image
                                                  src={imageUrl}
                                                  alt={`Media ${index + 1}`}
                                                  width={96}
                                                  height={96}
                                                  className="object-cover w-full h-full"
                                                  unoptimized
                                                  onError={(e) => {
                                                    // Fallback if image fails to load
                                                    const target = e.target as HTMLImageElement;
                                                    target.style.display = 'none';
                                                    const parent = target.parentElement;
                                                    if (parent) {
                                                      parent.innerHTML = `
                                                        <div class="flex flex-col items-center justify-center p-2">
                                                          <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                                          </svg>
                                                          <span class="text-xs text-gray-500 mt-1">Image</span>
                                                        </div>
                                                      `;
                                                    }
                                                  }}
                                                />
                                              );
                                            })()
                                          ) : isVideo ? (
                                            <div className="flex flex-col items-center justify-center p-2">
                                              <ImageIcon className="h-8 w-8 text-gray-400" />
                                              <span className="text-xs text-gray-500 mt-1">Video</span>
                                            </div>
                                          ) : (
                                            <div className="flex flex-col items-center justify-center p-2">
                                              <FileText className="h-8 w-8 text-gray-400" />
                                              <span className="text-xs text-gray-500 mt-1">File</span>
                                            </div>
                                          )}
                                        </div>
                                        <button
                                          onClick={() => {
                                            setKeptMediaUrls(prev => prev.filter((_, i) => i !== index))
                                          }}
                                          className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                          title="Remove media"
                                        >
                                          <XIcon className="h-4 w-4" />
                                        </button>
                                      </div>
                                    )
                                  })}
                                  
                                  {/* New Media Previews */}
                                  {newMediaFiles.map((mediaFile, index) => (
                                    <div key={`new-${index}`} className="relative group">
                                      <div className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center">
                                        {mediaFile.type === 'image' ? (
                                          <Image
                                            src={mediaFile.preview || ''}
                                            alt={mediaFile.file.name}
                                            width={96}
                                            height={96}
                                            className="object-cover w-full h-full"
                                          />
                                          ) : mediaFile.type === 'video' ? (
                                            <div className="relative w-full h-full group cursor-pointer" onClick={(e) => {
                                              const video = e.currentTarget.querySelector('video') as HTMLVideoElement
                                              if (video) {
                                                if (video.paused) {
                                                  video.play()
                                                } else {
                                                  video.pause()
                                                }
                                              }
                                            }}>
                                              <video
                                                src={mediaFile.preview || ''}
                                                className="w-full h-full object-cover"
                                                preload="metadata"
                                                muted
                                                playsInline
                                                onError={(e) => {
                                                  // Fallback to icon if video fails to load
                                                  const target = e.target as HTMLVideoElement
                                                  target.style.display = 'none'
                                                  const parent = target.parentElement
                                                  if (parent) {
                                                    parent.innerHTML = `
                                                      <div class="flex flex-col items-center justify-center p-2">
                                                        <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                                        </svg>
                                                        <span class="text-xs text-gray-500 mt-1 truncate max-w-[80px]">${mediaFile.file.name}</span>
                                                      </div>
                                                    `
                                                  }
                                                }}
                                                onPlay={(e) => {
                                                  const playIcon = e.currentTarget.parentElement?.querySelector('.play-icon-overlay')
                                                  if (playIcon) {
                                                    (playIcon as HTMLElement).style.display = 'none'
                                                  }
                                                }}
                                                onPause={(e) => {
                                                  const playIcon = e.currentTarget.parentElement?.querySelector('.play-icon-overlay')
                                                  if (playIcon) {
                                                    (playIcon as HTMLElement).style.display = 'flex'
                                                  }
                                                }}
                                              />
                                              <div className="play-icon-overlay absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                                <div className="bg-black/50 rounded-full p-2">
                                                  <Play className="w-6 h-6 text-white fill-white" />
                                                </div>
                                              </div>
                                            </div>
                                          ) : (
                                          <div className="flex flex-col items-center justify-center p-2">
                                            <FileText className="h-8 w-8 text-gray-400" />
                                            <span className="text-xs text-gray-500 mt-1 truncate max-w-[80px]">{mediaFile.file.name}</span>
                                          </div>
                                        )}
                                      </div>
                                      <button
                                        onClick={() => {
                                          setNewMediaFiles(prev => {
                                            const updated = [...prev]
                                            updated.splice(index, 1)
                                            // Revoke object URL to prevent memory leak
                                            if (mediaFile.preview) {
                                              URL.revokeObjectURL(mediaFile.preview)
                                            }
                                            return updated
                                          })
                                        }}
                                        className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                                        title="Remove media"
                                      >
                                        <XIcon className="h-4 w-4" />
                                      </button>
                                    </div>
                                  ))}
                                  
                                  {/* Upload Button - Always visible, inline with media */}
                                  <button
                                    onClick={() => {
                                      const input = document.createElement('input')
                                      input.type = 'file'
                                      input.multiple = true
                                      input.accept = 'image/*,video/*,application/pdf'
                                      
                                      input.onchange = async (e) => {
                                        const files = (e.target as HTMLInputElement).files
                                        if (!files || files.length === 0) return
                                        
                                        // Convert platform IDs to platform names for validation
                                        const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
                                        const selectedPlatformNames = new Set<string>()
                                        for (const platformOrId of post.platforms) {
                                          // Check if it's already a platform name
                                          if (supportedPlatforms.includes(platformOrId)) {
                                            selectedPlatformNames.add(platformOrId)
                                          } else {
                                            // Otherwise, treat it as an account ID and look it up
                                            const account = socialAccounts.find(acc => acc.id === platformOrId)
                                            if (account && account.platform) {
                                              selectedPlatformNames.add(account.platform)
                                            }
                                          }
                                        }
                                        
                                        const validationErrors: string[] = []
                                        const newMediaFilesToAdd: MediaFile[] = []
                                        
                                        // Process files asynchronously to validate
                                        for (const file of Array.from(files)) {
                                          // Reject SVG and WebP files
                                          if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
                                            validationErrors.push(`${file.name}: SVG files are not allowed`)
                                            continue
                                          }
                                          if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
                                            validationErrors.push(`${file.name}: WebP files are not allowed`)
                                            continue
                                          }
                                          
                                          // Determine file type
                                          let type: 'image' | 'video' | 'pdf' | 'other' = 'other'
                                          if (file.type.startsWith('image/')) {
                                            type = 'image'
                                          } else if (file.type.startsWith('video/')) {
                                            type = 'video'
                                          } else if (file.type === 'application/pdf') {
                                            type = 'pdf'
                                          }
                                          
                                          // Validate for each platform
                                          let isValidForAtLeastOnePlatform = false
                                          const platformErrors: string[] = []
                                          
                                          // Combine existing media (kept + new) for validation
                                          // Determine media type from kept URLs
                                          const keptMediaTypes: MediaType[] = keptMediaUrls.map(url => {
                                            const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
                                            const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                            if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
                                              return 'video'
                                            } else if (/\.pdf$/i.test(path)) {
                                              return 'document'
                                            } else if (/\.(gif)$/i.test(path)) {
                                              return 'gif'
                                            }
                                            return 'image'
                                          })
                                          
                                          const existingMedia = [
                                            ...keptMediaTypes.map(type => ({ type })),
                                            ...newMediaFiles.map(f => ({ type: (f.type === 'pdf' ? 'document' : f.type) as MediaType })),
                                            ...newMediaFilesToAdd.map(f => ({ type: (f.type === 'pdf' ? 'document' : f.type) as MediaType }))
                                          ]
                                          
                                          for (const platform of Array.from(selectedPlatformNames)) {
                                            const validation = validateMediaForPlatform(
                                              platform,
                                              file,
                                              existingMedia
                                            )
                                            
                                            if (validation.valid) {
                                              // For images, also check dimensions
                                              if (type === 'image') {
                                                const dimensionValidation = await validateImageDimensions(platform, file)
                                                if (!dimensionValidation.valid && dimensionValidation.error) {
                                                  platformErrors.push(`${platform}: ${dimensionValidation.error}`)
                                                } else {
                                                  isValidForAtLeastOnePlatform = true
                                                }
                                              } else {
                                                isValidForAtLeastOnePlatform = true
                                              }
                                            } else {
                                              const specs = getPlatformSpecs(platform)
                                              const platformName = specs?.displayName || platform
                                              platformErrors.push(`${platformName}: ${validation.errors.join(', ')}`)
                                            }
                                          }
                                          
                                          if (!isValidForAtLeastOnePlatform && selectedPlatformNames.size > 0) {
                                            validationErrors.push(`${file.name}: ${platformErrors.join('; ')}`)
                                          } else {
                                            newMediaFilesToAdd.push({
                                              file,
                                              preview: URL.createObjectURL(file),
                                              type
                                            })
                                          }
                                        }
                                        
                                        if (validationErrors.length > 0) {
                                          toast.error(`Validation errors:\n${validationErrors.join('\n')}`)
                                        }
                                        
                                        if (newMediaFilesToAdd.length > 0) {
                                          setNewMediaFiles(prev => [...prev, ...newMediaFilesToAdd])
                                          toast.success(`Added ${newMediaFilesToAdd.length} file(s)`)
                                        }
                                        
                                        // Clean up input
                                        input.remove()
                                      }
                                      
                                      input.click()
                                    }}
                                    className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 hover:border-palette-gold bg-gray-50 hover:bg-gray-100 flex flex-col items-center justify-center transition-colors cursor-pointer"
                                    title="Add media files"
                                  >
                                    <ImageIcon className="h-6 w-6 text-gray-400 mb-1" />
                                    <span className="text-xs text-gray-500">Add</span>
                                  </button>
                                </div>
                              </div>
                              
                              {/* Platforms - Editable */}
                              <div className="mb-3 space-y-2">
                                <div className="text-sm text-gray-600 font-medium">
                                  Platforms ({editPlatforms.length})
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  {/* Selected Platforms */}
                                  {(() => {
                                    // Get all unique accounts for editPlatforms
                                    // Handle both account IDs and platform names
                                    const accountMap = new Map<string, SocialAccount>()
                                    
                                    editPlatforms.forEach(platformOrId => {
                                      // First try to find by account ID
                                      const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
                                      if (accountById) {
                                        accountMap.set(accountById.id, accountById)
                                      } else {
                                        // If not found by ID, it might be a platform name
                                        // Find ALL accounts for this platform (not just the first one)
                                        const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
                                        accountsForPlatform.forEach(account => {
                                          accountMap.set(account.id, account)
                                        })
                                      }
                                    })
                                    
                                    return Array.from(accountMap.values()).map((account) => (
                                      <div key={account.id} className="relative group">
                                        <ConnectedSocialAccount
                                          account={account}
                                          size="sm"
                                          showConnectedDate={false}
                                          hideAccountInfo={true}
                                        />
                                        <button
                                          onClick={() => {
                                            if (accountMap.size > 1) {
                                              // Remove account ID from editPlatforms
                                              setEditPlatforms(prev => prev.filter(p => p !== account.id && p !== account.platform))
                                            } else {
                                              toast.error('At least one platform is required')
                                            }
                                          }}
                                          className="absolute -top-1 -right-1 bg-red-500 hover:bg-red-600 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                                          title="Remove platform"
                                        >
                                          <XIcon className="h-3 w-3" />
                                        </button>
                                      </div>
                                    ))
                                  })()}
                                  
                                  {/* Available Platforms (shown when + is clicked) - to the RIGHT of selected ones */}
                                  {showAvailablePlatforms && (() => {
                                    // Get accounts that are not already added (check both account ID and platform name)
                                    const availableAccounts = socialAccounts.filter(account => {
                                      // Check if account ID is already in editPlatforms
                                      if (editPlatforms.includes(account.id)) {
                                        return false
                                      }
                                      // Check if platform name is already in editPlatforms (backward compatibility)
                                      if (editPlatforms.includes(account.platform)) {
                                        return false
                                      }
                                      return true
                                    })
                                    
                                    if (availableAccounts.length === 0) {
                                      return null
                                    }
                                    
                                    return availableAccounts.map((account) => {
                                      const isSelected = editPlatforms.includes(account.id) || selectedAvailablePlatforms.includes(account.id)
                                      return (
                                        <button
                                          key={account.id}
                                          onClick={() => {
                                            // Add account ID directly to editPlatforms
                                            if (isSelected) {
                                              // Remove from both editPlatforms and selectedAvailablePlatforms
                                              setEditPlatforms(prev => prev.filter(p => p !== account.id && p !== account.platform))
                                              setSelectedAvailablePlatforms(prev => prev.filter(p => p !== account.id))
                                            } else {
                                              // Add account ID to editPlatforms
                                              setEditPlatforms(prev => {
                                                // Remove platform name if present (backward compatibility)
                                                const filtered = prev.filter(p => p !== account.platform)
                                                return [...filtered, account.id]
                                              })
                                              setSelectedAvailablePlatforms(prev => [...prev, account.id])
                                            }
                                          }}
                                          className={`relative transition-opacity ${isSelected ? 'opacity-100 ring-2 ring-palette-gold' : 'opacity-50 hover:opacity-75'}`}
                                          title={`${isSelected ? 'Remove' : 'Add'} ${account.accountName || account.platform}`}
                                        >
                                          <ConnectedSocialAccount
                                            account={account}
                                            size="sm"
                                            showConnectedDate={false}
                                            hideAccountInfo={true}
                                            selectable={false}
                                          />
                                        </button>
                                      )
                                    })
                                  })()}
                                  
                                  {/* Add Platform Button - Rounded + icon (hidden when showing available platforms) */}
                                  {!showAvailablePlatforms && (() => {
                                    // Get accounts that are not already added (check both account ID and platform name)
                                    const availableAccounts = socialAccounts.filter(account => {
                                      // Check if account ID is already in editPlatforms
                                      if (editPlatforms.includes(account.id)) {
                                        return false
                                      }
                                      // Check if platform name is already in editPlatforms (backward compatibility)
                                      if (editPlatforms.includes(account.platform)) {
                                        return false
                                      }
                                      return true
                                    })
                                    
                                    if (availableAccounts.length === 0) return null
                                    
                                    return (
                                      <button
                                        onClick={() => {
                                          // Opening: show available platforms
                                          setShowAvailablePlatforms(true)
                                          setSelectedAvailablePlatforms([])
                                        }}
                                        className="w-12 h-12 rounded-full border-2 border-gray-300 hover:border-palette-gold bg-white hover:bg-gray-50 flex items-center justify-center transition-colors cursor-pointer"
                                        title="Add platform"
                                      >
                                        <Plus className="h-5 w-5 text-gray-600" />
                                      </button>
                                    )
                                  })()}
                                </div>
                              </div>
                              <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    // Clean up object URLs to prevent memory leaks
                                    newMediaFiles.forEach(file => {
                                      if (file.preview) {
                                        URL.revokeObjectURL(file.preview)
                                      }
                                    })
                                    setEditingPost(null)
                                    setKeptMediaUrls([])
                                    setNewMediaFiles([])
                                    setEditPlatforms([])
                                    setShowAvailablePlatforms(false)
                                    setSelectedAvailablePlatforms([])
                                  }}
                                  className="border-gray-300 bg-white hover:bg-gray-50"
                                >
                                  Cancel
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={handleSaveEdit}
                                  disabled={isSavingEdit}
                                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                                >
                                  {isSavingEdit ? (
                                    <>
                                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                      Saving...
                                    </>
                                  ) : (
                                    'Save Changes'
                                  )}
                                </Button>
                              </div>
                            </>
                          ) : (
                            <>
                              <p className="mb-3 text-palette-navy whitespace-pre-wrap">
                                {renderBoldText(post.content.text)}
                              </p>
                              
                              {/* Media Display */}
                              {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
                                <div className="mb-3 flex flex-wrap gap-2">
                                  {post.content.mediaUrls.map((url, index) => {
                                    // Determine media type from URL
                                    // Handle both Firebase Storage and Google Cloud Storage URLs
                                    const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                                    const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                                    // Check for image extensions in path or URL
                                    const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path) || 
                                                   /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(url) || 
                                                   url.includes('image') ||
                                                   url.includes('generated-image')
                                    // Check for video extensions in path or URL
                                    const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path) || 
                                                   /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(url) || 
                                                   url.includes('video')
                                    
                                    return (
                                      <div key={index} className="relative">
                                        <div 
                                          className="w-24 h-24 rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center cursor-pointer hover:opacity-80 transition-opacity"
                                          onClick={() => {
                                            if (post.content.mediaUrls) {
                                              const clickedIndex = post.content.mediaUrls.indexOf(url)
                                              setSelectedMediaUrls(post.content.mediaUrls)
                                              setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                            }
                                          }}
                                        >
                                          {isImage ? (
                                            (() => {
                                              // Check if it's already a proxy URL (old records)
                                              const isProxyUrl = url.includes('/api/image/proxy');
                                              // Check if it's a Firebase Storage URL
                                              const isFirebaseStorage = url.includes('firebasestorage.googleapis.com');
                                              
                                              let imageUrl: string;
                                              if (isProxyUrl) {
                                                // Old proxy URL - use as-is (proxy endpoint will handle nested URLs)
                                                imageUrl = url.startsWith('http') ? url : `/${url}`;
                                              } else if (isFirebaseStorage) {
                                                // Direct Firebase Storage URL - wrap in proxy
                                                imageUrl = `/api/image/proxy?url=${encodeURIComponent(url)}`;
                                              } else {
                                                // Other URL - use as-is
                                                imageUrl = url;
                                              }
                                              
                                              return (
                                                <Image
                                                  src={imageUrl}
                                                  alt={`Media ${index + 1}`}
                                                  width={96}
                                                  height={96}
                                                  className="object-cover w-full h-full"
                                                  unoptimized
                                                  onError={(e) => {
                                                    // Fallback if image fails to load
                                                    const target = e.target as HTMLImageElement
                                                    target.style.display = 'none'
                                                    const parent = target.parentElement
                                                    if (parent) {
                                                      parent.innerHTML = `
                                                        <div class="flex flex-col items-center justify-center p-2">
                                                          <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                                          </svg>
                                                          <span class="text-xs text-gray-500 mt-1">Image</span>
                                                        </div>
                                                      `
                                                    }
                                                  }}
                                                />
                                              );
                                            })()
                                          ) : isVideo ? (
                                            <div className="relative w-full h-full group cursor-pointer" onClick={(e) => {
                                              e.stopPropagation()
                                              // Open preview dialog instead of playing/pausing
                                              if (post.content.mediaUrls) {
                                                const clickedIndex = post.content.mediaUrls.indexOf(url)
                                                setSelectedMediaUrls(post.content.mediaUrls)
                                                setSelectedMediaIndex(clickedIndex >= 0 ? clickedIndex : 0)
                                              }
                                            }}>
                                              <video
                                                src={url}
                                                className="w-full h-full object-cover"
                                                preload="metadata"
                                                muted
                                                playsInline
                                                onError={(e) => {
                                                  // Fallback to icon if video fails to load
                                                  const target = e.target as HTMLVideoElement
                                                  target.style.display = 'none'
                                                  const parent = target.parentElement
                                                  if (parent) {
                                                    parent.innerHTML = `
                                                      <div class="flex flex-col items-center justify-center p-2">
                                                        <svg class="h-8 w-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                                        </svg>
                                                        <span class="text-xs text-gray-500 mt-1">Video</span>
                                                      </div>
                                                    `
                                                  }
                                                }}
                                                onPlay={(e) => {
                                                  const playIcon = e.currentTarget.parentElement?.querySelector('.play-icon-overlay')
                                                  if (playIcon) {
                                                    (playIcon as HTMLElement).style.display = 'none'
                                                  }
                                                }}
                                                onPause={(e) => {
                                                  const playIcon = e.currentTarget.parentElement?.querySelector('.play-icon-overlay')
                                                  if (playIcon) {
                                                    (playIcon as HTMLElement).style.display = 'flex'
                                                  }
                                                }}
                                              />
                                              <div className="play-icon-overlay absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                                <div className="bg-black/50 rounded-full p-2">
                                                  <Play className="w-6 h-6 text-white fill-white" />
                                                </div>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="flex flex-col items-center justify-center p-2">
                                              <FileText className="h-8 w-8 text-gray-400" />
                                              <span className="text-xs text-gray-500 mt-1">File</span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                              
                              <div className="flex items-center gap-2">
                                {(() => {
                                  // Get all unique accounts for this post
                                  // Handle both account IDs and platform names
                                  const accountMap = new Map<string, SocialAccount>()
                                  
                                  post.platforms.forEach(platformOrId => {
                                    // First try to find by account ID
                                    const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
                                    if (accountById) {
                                      accountMap.set(accountById.id, accountById)
                                    } else {
                                      // If not found by ID, it might be a platform name
                                      // Find ALL accounts for this platform (not just the first one)
                                      const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
                                      accountsForPlatform.forEach(account => {
                                        accountMap.set(account.id, account)
                                      })
                                    }
                                  })
                                  
                                  return Array.from(accountMap.values()).map((account) => (
                                    <ConnectedSocialAccount
                                      key={account.id}
                                      account={account}
                                      size="sm"
                                      showConnectedDate={false}
                                      hideAccountInfo={true}
                                    />
                                  ))
                                })()}
                              </div>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
              </CarouselItem>
            )
          })}
                </CarouselContent>
                {reviewPosts.length > 1 && (
                  <>
                    <CarouselPrevious className="-left-12 bg-white border-gray-300 hover:bg-gray-50 shadow-md" />
                    <CarouselNext className="-right-12 bg-white border-gray-300 hover:bg-gray-50 shadow-md" />
                  </>
                )}
              </Carousel>
            </div>
          </>
        )}

        {/* Schedule Overview - Moved to bottom */}
        <ScheduleOverviewCalendar 
          posts={scheduledPosts} 
          campaigns={campaigns}
          campaignId={campaignId}
          onOpenPost={(p) => setSelectedPostForPreview(p)}
          className="mt-6 mb-6" 
        />
      </div>

      {/* Edit dialog removed in favor of inline editing */}

      {/* Hide native picker icons so chips keep a single left icon */}
      <style jsx global>{`
        .hide-picker::-webkit-calendar-picker-indicator { display: none; }
        .hide-picker::-webkit-inner-spin-button { display: none; }
        .hide-picker::-webkit-clear-button { display: none; }
        .hide-picker { -moz-appearance: textfield; }
      `}</style>

      {/* Multi-Platform Preview Dialog */}
      {previewPost && (
        <Dialog open={!!previewPost} onOpenChange={(open) => !open && setPreviewPost(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-white">
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold text-palette-navy">
                Post Preview - All Platforms
              </DialogTitle>
            </DialogHeader>
            <div className="mt-4">
              <MultiPlatformPreview
                post={previewPost}
                userName={user?.displayName || user?.email || 'User'}
                userHandle={user?.email?.split('@')[0] || 'username'}
                userAvatar={user?.photoURL || undefined}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Media Preview Dialog */}
      {selectedMediaUrls && selectedMediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={selectedMediaUrls}
          initialIndex={selectedMediaIndex}
          open={!!selectedMediaUrls}
          onOpenChange={(open) => !open && setSelectedMediaUrls(null)}
        />
      )}

      {/* Post Preview Dialog (for full edit mode) */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaign}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={async () => {
            if (!selectedPostForPreview) return
            if (!canEditOrDeletePost(selectedPostForPreview)) {
              toast.error('Cannot delete posts that have been published or failed')
              return
            }
            // Don't allow deletion from preview in review mode
            toast.info('Please approve or edit posts from the review screen')
          }}
        />
      )}

      {/* Fixed Finish Review Button - Bottom Right */}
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
  )
}

