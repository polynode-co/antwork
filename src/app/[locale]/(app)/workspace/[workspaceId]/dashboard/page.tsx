'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { UserInvitationsBanner } from '@/components/workspace/user-invitations-banner'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { BrandDNA, SocialAccount, ScheduledPost } from '@/types/database'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { 
  Calendar, 
  Megaphone, 
  TrendingUp, 
  Clock,
  CheckCircle,
  AlertCircle,
  Info,
  Database,
  FileText,
  Image as ImageIcon,
  Building2,
  Target,
  ArrowRight
} from 'lucide-react'
import { DatabaseService } from '@/services/database-service'
import { KnowledgeBase, ProductService, CaseStudy, BusinessMetric, RecentNews, ContentAsset } from '@/types/database'
import { getCampaignStatus } from '@/lib/campaign-status'
import { 
  calculateBrandIdentityCompletion, 
  calculateTargetAudienceCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { CampaignsPostsChart } from '@/components/workspace/campaigns-posts-chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations } from 'next-intl'

// Module-level cache to prevent duplicate API calls across component remounts (React Strict Mode / HMR)
const mediaFetchCache = new Map<string, { data: { count: number; images: number; videos: number }; timestamp: number }>()
const CACHE_DURATION = 30000 // 30 seconds

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()
  
  if (!post.platforms || post.platforms.length === 0) return result
  
  for (const platformOrId of post.platforms) {
    // Check if it's already a platform name
    if (supportedPlatforms.includes(platformOrId)) {
      const key = `platform-${platformOrId}`
      if (!seen.has(key)) {
        seen.add(key)
        result.push({ platform: platformOrId, account: null })
      }
    } else {
      // Otherwise, treat it as an account ID and look it up
      const account = socialAccounts.find(acc => acc.id === platformOrId)
      if (account && account.platform) {
        const key = `account-${account.id}`
        if (!seen.has(key)) {
          seen.add(key)
          result.push({ platform: account.platform, account })
        }
      }
    }
  }
  
  return result
}

export default function WorkspaceDashboard() {
  const { 
    campaigns, 
    scheduledPosts, 
    currentWorkspace
  } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts: allSocialAccounts } = useSocialAccounts()
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const [hasPendingInvitations, setHasPendingInvitations] = useState<boolean>(false)
  const isHandlingQueryParam = useRef(false)
  
  // Check for query param to redirect to brand DNA page after extraction
  useEffect(() => {
    if (!currentWorkspace || isHandlingQueryParam.current) return

    const shouldOpen = searchParams.get('openBrandDna') === 'true'

    if (shouldOpen) {
      isHandlingQueryParam.current = true
      
      // Redirect to brand DNA page
      router.push(`/workspace/${workspaceId}/brand-dna`)
    }
  }, [currentWorkspace, searchParams, workspaceId, router])
  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | '365'>('30')
  const tQuickStats = useTranslations('dashboard.quickStats')
  const tScorecards = useTranslations('dashboard.scorecards')
  const tPublicationStatus = useTranslations('dashboard.publicationStatus')
  const tRecentActivity = useTranslations('dashboard.recentActivity')
  const tPendingActions = useTranslations('dashboard.pendingActions')
  const tBrandDna = useTranslations('dashboard.brandDna')

  // Calculate date range based on selection
  const dateRangeDates = useMemo(() => {
    const today = new Date()
    today.setHours(23, 59, 59, 999) // End of today
    const daysAgo = new Date(today)
    daysAgo.setDate(daysAgo.getDate() - parseInt(dateRange))
    daysAgo.setHours(0, 0, 0, 0) // Start of that day
    return { start: daysAgo, end: today }
  }, [dateRange])
  
  // Knowledge Base data
  const [knowledgeBaseData, setKnowledgeBaseData] = useState<{
    products: ProductService[]
    caseStudies: CaseStudy[]
    metrics: BusinessMetric[]
    recentNews: RecentNews[]
    contentAssets: ContentAsset[]
  }>({
    products: [],
    caseStudies: [],
    metrics: [],
    recentNews: [],
    contentAssets: []
  })

  // Brand DNA completion data
  const [brandDnaCompletion, setBrandDnaCompletion] = useState<{
    brandIdentity: number
    targetAudience: number
    contentGuidelines: number
  }>({
    brandIdentity: 0,
    targetAudience: 0,
    contentGuidelines: 0
  })
  
  // Media data (uploaded)
  const [uploadedMediaStats, setUploadedMediaStats] = useState<{
    count: number
    images: number
    videos: number
  }>({
    count: 0,
    images: 0,
    videos: 0
  })
  
  // Get workspace-specific data
  const workspaceCampaigns = useMemo(() => 
    campaigns.filter(c => c.workspaceId === workspaceId),
    [campaigns, workspaceId]
  )
  const workspacePosts = useMemo(() => 
    scheduledPosts.filter(p => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  // Calculate workspace metrics (removed unused variable)

  // Helper to get platform-specific status
  const getPlatformStatus = useCallback((post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
    const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
    
    // If post is draft, all platforms are draft
    if (post.status === 'draft') return 'draft'
    
    // Check if scheduled time has passed
    const isPastScheduledTime = post.scheduledFor <= new Date()
    
    // If post is scheduled and not yet published, check if platform has status
    if (post.status === 'scheduled' && !isPastScheduledTime) {
      if (!status) return 'scheduled'
    }
    
    // Handle explicit string status
    if (status === 'success') return 'success'
    if (status === 'failed') return 'failed'
    
    // Handle explicit object status
    if (typeof status === 'object' && status !== null && 'status' in status) {
      if (status.status === 'success') return 'success'
      if (status.status === 'failed') return 'failed'
    }
    
    // If there's no explicit status recorded:
    // - If scheduled time has passed, it means publishing should have happened but didn't = failed
    // - If scheduled time hasn't passed, it's still scheduled
    if (isPastScheduledTime) {
      // Time has passed but no status recorded = failed (publishing should have happened)
      return 'failed'
    }
    
    // Still scheduled, no status yet
    return 'scheduled'
  }, [])

  // Expand posts into rows (one per platform/account) - filtered by date range
  const expandedRows = useMemo(() => {
    const rows: Array<{
      post: ScheduledPost;
      platform: string;
      account: SocialAccount | null;
      platformStatus: 'success' | 'failed' | 'scheduled' | 'draft';
    }> = []
    workspacePosts.forEach(post => {
      // Filter by date range
      const postDate = new Date(post.scheduledFor)
      if (postDate < dateRangeDates.start || postDate > dateRangeDates.end) {
        return
      }
      
      const platformAccounts = getPostPlatformAccounts(post, allSocialAccounts)
      platformAccounts.forEach(({ platform, account }) => {
        const platformStatus = getPlatformStatus(post, platform)
        rows.push({
          post,
          platform,
          account,
          platformStatus
        })
      })
    })
    return rows
  }, [workspacePosts, allSocialAccounts, getPlatformStatus, dateRangeDates])

  // Get posts by status - counting platform-specific rows
  const publishedPosts = expandedRows.filter(row => row.platformStatus === 'success').length
  const scheduledPostsCount = expandedRows.filter(row => row.platformStatus === 'scheduled').length
  const draftPosts = expandedRows.filter(row => row.platformStatus === 'draft').length
  const failedPosts = expandedRows.filter(row => row.platformStatus === 'failed').length

  // Load social accounts from Firestore (removed unused function)

  // Load logo from brand DNA (removed unused effect)

  // Get upcoming posts (within date range, future only)
  const upcomingPosts = useMemo(() => {
    const now = new Date()
    return workspacePosts.filter(post => {
      const postDate = new Date(post.scheduledFor)
      return postDate > now && postDate <= dateRangeDates.end
    }).length
  }, [workspacePosts, dateRangeDates])

  // Get recent activity (posts created within date range)
  const recentActivity = useMemo(() => {
    return workspacePosts.filter(post => {
      const createdAt = new Date(post.createdAt)
      return createdAt >= dateRangeDates.start && createdAt <= dateRangeDates.end
    }).length
  }, [workspacePosts, dateRangeDates])

  // Get icon from name (removed unused function)

  // Load Knowledge Base data
  useEffect(() => {
    const loadKnowledgeBase = async () => {
      if (!currentWorkspace) return
      
      try {
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${currentWorkspace.id}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          setKnowledgeBaseData({
            products: Array.isArray(kb.products) ? kb.products : [],
            caseStudies: Array.isArray(kb.caseStudies) ? kb.caseStudies : [],
            metrics: Array.isArray(kb.metrics) ? kb.metrics : [],
            recentNews: Array.isArray(kb.recentNews) ? kb.recentNews : [],
            contentAssets: Array.isArray(kb.contentAssets) ? kb.contentAssets : []
          })
        }
      } catch (error) {
        console.error('Error loading knowledge base:', error)
      }
    }
    
    loadKnowledgeBase()
  }, [currentWorkspace])

  // Load Brand DNA completion data
  useEffect(() => {
    const loadBrandDnaCompletion = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          const brandIdentityCompletion = calculateBrandIdentityCompletion(brandDna)
          const targetAudienceCompletion = calculateTargetAudienceCompletion(brandDna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(brandDna)
          
          setBrandDnaCompletion({
            brandIdentity: brandIdentityCompletion,
            targetAudience: targetAudienceCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // If no brand DNA exists, all sections are 0% complete
          setBrandDnaCompletion({
            brandIdentity: 0,
            targetAudience: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA completion:', error)
        setBrandDnaCompletion({
          brandIdentity: 0,
          targetAudience: 0,
          contentGuidelines: 0
        })
      }
    }
    
    loadBrandDnaCompletion()
  }, [currentWorkspace])

  // Check for pending invitations
  useEffect(() => {
    const checkPendingInvitations = async () => {
      if (!user?.email) {
        setHasPendingInvitations(false)
        return
      }

      try {
        const invitationsRef = collection(db, 'workspace_invitations')
        const q = query(
          invitationsRef,
          where('invitedEmail', '==', user.email.toLowerCase()),
          where('status', '==', 'pending')
        )
        const snapshot = await getDocs(q)
        setHasPendingInvitations(!snapshot.empty)
      } catch (error) {
        console.error('Error checking pending invitations:', error)
        setHasPendingInvitations(false)
      }
    }

    checkPendingInvitations()
  }, [user?.email])

  // Calculate media stats from posts (no API call needed for post media)
  const postMediaStats = useMemo(() => {
    const posts = scheduledPosts.filter(p => p.workspaceId === workspaceId)
    const mediaUrlsSet = new Set<string>()
    let images = 0
    let videos = 0
    
    posts.forEach(post => {
      if (post.content?.mediaUrls) {
        post.content.mediaUrls.forEach(url => {
          if (!mediaUrlsSet.has(url)) {
            mediaUrlsSet.add(url)
            if (url.includes('image') || /\.(jpg|jpeg|png|gif|webp)$/i.test(url)) {
              images++
            } else if (url.includes('video') || /\.(mp4|mov|avi|webm)$/i.test(url)) {
              videos++
            }
          }
        })
      }
    })
    
    return {
      postMediaCount: mediaUrlsSet.size,
      postImages: images,
      postVideos: videos,
      usedMediaCount: mediaUrlsSet.size
    }
  }, [scheduledPosts, workspaceId])

  // Load uploaded media stats from API (with module-level caching to prevent duplicate calls)
  useEffect(() => {
    if (!workspaceId) return
    
    // Check module-level cache first
    const cached = mediaFetchCache.get(workspaceId)
    const now = Date.now()
    
    if (cached && (now - cached.timestamp) < CACHE_DURATION) {
      // Use cached data
      setUploadedMediaStats(cached.data)
      return
    }
    
    // Prevent concurrent fetches for the same workspace
    const fetchKey = `fetching_${workspaceId}`
    if (mediaFetchCache.has(fetchKey)) return
    mediaFetchCache.set(fetchKey, { data: { count: 0, images: 0, videos: 0 }, timestamp: now })
    
    const loadMediaStats = async () => {
      try {
        const response = await fetch(`/api/workspace/${workspaceId}/media`)
        let uploadedMedia = 0
        let uploadedImages = 0
        let uploadedVideos = 0
        
        if (response.ok) {
          const { media } = await response.json()
          media.forEach((m: { type: string; url: string }) => {
            uploadedMedia++
            if (m.type === 'image') uploadedImages++
            if (m.type === 'video') uploadedVideos++
          })
        }
        
        const data = {
          count: uploadedMedia,
          images: uploadedImages,
          videos: uploadedVideos
        }
        
        // Store in cache
        mediaFetchCache.set(workspaceId, { data, timestamp: Date.now() })
        mediaFetchCache.delete(fetchKey)
        
        setUploadedMediaStats(data)
      } catch (error) {
        console.error('Error loading media stats:', error)
        mediaFetchCache.delete(fetchKey)
      }
    }
    
    loadMediaStats()
  }, [workspaceId])

  // Combine uploaded media with post media for display
  const mediaStats = useMemo(() => {
    return {
      total: uploadedMediaStats.count + postMediaStats.postMediaCount,
      images: uploadedMediaStats.images + postMediaStats.postImages,
      videos: uploadedMediaStats.videos + postMediaStats.postVideos,
      inUse: postMediaStats.usedMediaCount
    }
  }, [uploadedMediaStats, postMediaStats])

  // Calculate Knowledge Base total entries
  const knowledgeBaseTotal = useMemo(() => {
    return knowledgeBaseData.products.length +
           knowledgeBaseData.caseStudies.length +
           knowledgeBaseData.metrics.length +
           knowledgeBaseData.recentNews.length +
           knowledgeBaseData.contentAssets.length
  }, [knowledgeBaseData])

  // Calculate campaign overview stats (from campaigns page)
  const campaignOverviewStats = useMemo(() => {
    return {
      planning: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'planning').length,
      inReview: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'in_review').length,
      scheduled: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'scheduled').length,
      running: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'running').length,
      published: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'published').length,
    }
  }, [workspaceCampaigns])

  // Calculate incomplete brand DNA sections
  const incompleteBrandDnaSections = useMemo(() => {
    const sections: Array<{ name: string; completion: number; icon: React.ReactNode }> = []
    
    if (brandDnaCompletion.brandIdentity < 100) {
      sections.push({
        name: 'Brand Identity',
        completion: brandDnaCompletion.brandIdentity,
        icon: <Building2 className="h-4 w-4 text-orange-600" />
      })
    }
    
    if (brandDnaCompletion.targetAudience < 100) {
      sections.push({
        name: 'Target Audience',
        completion: brandDnaCompletion.targetAudience,
        icon: <Target className="h-4 w-4 text-blue-600" />
      })
    }
    
    if (brandDnaCompletion.contentGuidelines < 100) {
      sections.push({
        name: 'Content Guidelines',
        completion: brandDnaCompletion.contentGuidelines,
        icon: <FileText className="h-4 w-4 text-purple-600" />
      })
    }
    
    return sections
  }, [brandDnaCompletion])

  if (!currentWorkspace) return null

  return (
    <>
      <div className="flex-1 overflow-auto p-4 sm:p-6 bg-white relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-35 transform -rotate-12" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-30 transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-40 transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-35 transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-30 transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-35 transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-30 transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-35 transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-30 transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-35 transform -rotate-45" />
          {/* Additional ants for more visibility */}
          <Image src="/logo.svg" alt="" width={42} height={42} className="absolute top-[5%] right-[10%] opacity-30 transform rotate-25" />
          <Image src="/logo.svg" alt="" width={33} height={33} className="absolute top-[50%] left-[5%] opacity-35 transform -rotate-20" />
          <Image src="/logo.svg" alt="" width={27} height={27} className="absolute bottom-[5%] left-[20%] opacity-30 transform rotate-50" />
          <Image src="/logo.svg" alt="" width={39} height={39} className="absolute top-[35%] left-[35%] opacity-35 transform -rotate-40" />
          <Image src="/logo.svg" alt="" width={31} height={31} className="absolute bottom-[50%] right-[35%] opacity-30 transform rotate-15" />
          <Image src="/logo.svg" alt="" width={44} height={44} className="absolute top-[80%] left-[15%] opacity-35 transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={26} height={26} className="absolute bottom-[10%] right-[5%] opacity-30 transform rotate-45" />
          <Image src="/logo.svg" alt="" width={37} height={37} className="absolute top-[45%] right-[40%] opacity-35 transform -rotate-55" />
          <Image src="/logo.svg" alt="" width={29} height={29} className="absolute bottom-[60%] left-[40%] opacity-30 transform rotate-30" />
          <Image src="/logo.svg" alt="" width={41} height={41} className="absolute top-[20%] left-[50%] opacity-35 transform -rotate-25" />
        </div>

      </div>

            <div className="max-w-[1600px] mx-auto space-y-4 sm:space-y-6 relative z-10">
              {/* Scorecards Section */}
              <div>
                <div className="mb-3 sm:mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base sm:text-lg font-semibold text-gray-900">
                      {currentWorkspace?.name || "Workspace"} {tQuickStats('title')}
                    </h2>
                    <p className="text-xs sm:text-sm text-gray-500">{tQuickStats('subtitle')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="date-range" className="text-xs sm:text-sm text-gray-600 whitespace-nowrap">
                      {tQuickStats('timeRange')}
                    </label>
                    <Select value={dateRange} onValueChange={(value: '7' | '30' | '90' | '365') => setDateRange(value)}>
                      <SelectTrigger id="date-range" className="w-[120px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="7">{tQuickStats('last7Days')}</SelectItem>
                        <SelectItem value="30">{tQuickStats('last30Days')}</SelectItem>
                        <SelectItem value="90">{tQuickStats('last90Days')}</SelectItem>
                        <SelectItem value="365">{tQuickStats('lastYear')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                
                {/* Other Scorecards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                  {/* Posts Scorecard */}
                  <Link href={`/workspace/${workspaceId}/posts`} className="block">
                    <Card className="bg-white border border-gray-200 hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-green-100 rounded-lg">
                            <FileText className="h-5 w-5 text-green-600" />
                          </div>
                          <span className="text-xs text-gray-500">{tScorecards('posts.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-palette-navy mb-1">{workspacePosts.length}</p>
                        <p className="text-xs text-gray-600">{tScorecards('posts.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500">{tScorecards('posts.published')}</span>
                            <span className="ml-1 font-semibold text-green-600">{publishedPosts}</span>
                          </div>
                          <div>
                            <span className="text-gray-500">{tScorecards('posts.scheduled')}</span>
                            <span className="ml-1 font-semibold text-blue-600">{scheduledPostsCount}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Campaign Scorecard */}
                  <Link href={`/workspace/${workspaceId}/campaigns`} className="block">
                    <Card className="bg-white border border-gray-200 hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-purple-100 rounded-lg">
                            <Megaphone className="h-5 w-5 text-purple-600" />
                          </div>
                          <span className="text-xs text-gray-500">{tScorecards('campaigns.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-palette-navy mb-1">{workspaceCampaigns.length}</p>
                        <p className="text-xs text-gray-600">{tScorecards('campaigns.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500">{tScorecards('campaigns.running')}</span>
                            <span className="ml-1 font-semibold text-orange-600">{campaignOverviewStats.running}</span>
                          </div>
                          <div>
                            <span className="text-gray-500">{tScorecards('campaigns.inReview')}</span>
                            <span className="ml-1 font-semibold text-purple-600">{campaignOverviewStats.inReview}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Media Scorecard */}
                  <Link href={`/workspace/${workspaceId}/media`} className="block">
                    <Card className="bg-white border border-gray-200 hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-indigo-100 rounded-lg">
                            <ImageIcon className="h-5 w-5 text-indigo-600" />
                          </div>
                          <span className="text-xs text-gray-500">{tScorecards('media.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-palette-navy mb-1">{mediaStats.total}</p>
                        <p className="text-xs text-gray-600">{tScorecards('media.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500">{tScorecards('media.images')}</span>
                            <span className="ml-1 font-semibold text-gray-700">{mediaStats.images}</span>
                          </div>
                          <div>
                            <span className="text-gray-500">{tScorecards('media.videos')}</span>
                            <span className="ml-1 font-semibold text-gray-700">{mediaStats.videos}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Knowledge Base Scorecard */}
                  <Link href={`/workspace/${workspaceId}/knowledge-base`} className="block">
                    <Card className="bg-white border border-gray-200 hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-blue-100 rounded-lg">
                            <Database className="h-5 w-5 text-blue-600" />
                          </div>
                          <span className="text-xs text-gray-500">{tScorecards('knowledgeBase.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-palette-navy mb-1">{knowledgeBaseTotal}</p>
                        <p className="text-xs text-gray-600">{tScorecards('knowledgeBase.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500">{tScorecards('knowledgeBase.products')}</span>
                            <span className="ml-1 font-semibold text-gray-700">{knowledgeBaseData.products.length}</span>
                          </div>
                          <div>
                            <span className="text-gray-500">{tScorecards('knowledgeBase.caseStudies')}</span>
                            <span className="ml-1 font-semibold text-gray-700">{knowledgeBaseData.caseStudies.length}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>
                </div>
              </div>

              {/* Activity Chart */}
              <div className="mb-6">
                <CampaignsPostsChart 
                  posts={workspacePosts}
                  socialAccounts={allSocialAccounts}
                  dateRange={parseInt(dateRange)}
                />
              </div>

              {/* Activity Overview */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg font-semibold text-gray-900">{tPublicationStatus('title')}</CardTitle>
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-4 w-4 text-gray-400 hover:text-gray-600 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="bg-gray-800 text-white max-w-xs">
                            <p>{tPublicationStatus('tooltip')}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <CardDescription>{tPublicationStatus('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-600" />
                        <span className="text-sm text-gray-600">{tPublicationStatus('published')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-green-100 text-green-800">
                        {publishedPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-600" />
                        <span className="text-sm text-gray-600">{tPublicationStatus('scheduled')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                        {scheduledPostsCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-yellow-600" />
                        <span className="text-sm text-gray-600">{tPublicationStatus('drafts')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                        {draftPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-red-600" />
                        <span className="text-sm text-gray-600">{tPublicationStatus('failed')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-red-100 text-red-800">
                        {failedPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">{tRecentActivity('title')}</CardTitle>
                    <CardDescription>{tRecentActivity('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-purple-600" />
                        <span className="text-sm text-gray-600">{tRecentActivity('postsCreated')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-purple-100 text-purple-800">
                        {recentActivity}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-orange-600" />
                        <span className="text-sm text-gray-600">{tRecentActivity('upcomingPublications')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-orange-100 text-orange-800">
                        {upcomingPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                {/* Workspace Invitations Card */}
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 flex flex-col">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">{tPendingActions('title')}</CardTitle>
                    <CardDescription>{tPendingActions('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 max-h-[280px] overflow-y-auto flex-1">
                    <UserInvitationsBanner />
                    
                    {/* Incomplete Brand DNA Sections */}
                    {incompleteBrandDnaSections.length > 0 && (
                      <div className={`space-y-3 ${hasPendingInvitations ? 'pt-4 border-t border-gray-200' : ''}`}>
                        <div className="text-sm font-medium text-gray-700 mb-2">{tPendingActions('completeBrandProfile')}</div>
                        {incompleteBrandDnaSections.map((section) => {
                          const sectionNameKey = section.name === 'Brand Identity' ? 'brandIdentity' : 
                                               section.name === 'Target Audience' ? 'targetAudience' : 
                                               'contentGuidelines'
                          return (
                            <button
                              key={section.name}
                              onClick={() => router.push(`/workspace/${workspaceId}/brand-dna`)}
                              className="flex items-center justify-between p-3 rounded-lg border border-gray-200 hover:bg-gray-50 hover:border-gray-300 transition-colors group w-full text-left"
                            >
                              <div className="flex items-center gap-3">
                                {section.icon}
                                <div>
                                  <div className="text-sm font-medium text-gray-900">{tBrandDna(sectionNameKey)}</div>
                                  <div className="text-xs text-gray-500">{section.completion} {tPendingActions('complete')}</div>
                                </div>
                              </div>
                              <ArrowRight className="h-4 w-4 text-gray-400 group-hover:text-gray-600 transition-colors" />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
      </div>

    </>
  )
}

