'use client'

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { UserInvitationsBanner } from '@/components/workspace/user-invitations-banner'
import { DomainVerificationBanner } from '@/components/workspace/domain-verification-banner'
import { useParams, useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { BrandDNA, SocialAccount, ScheduledPost, SearchConfig } from '@/types/database'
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
  FileText,
  Building2,
  ArrowRight,
  Database,
  Share2,
  RefreshCw
} from 'lucide-react'
import { DatabaseService } from '@/services/database-service'
import { getCampaignStatus } from '@/lib/campaign-status'
import { 
  calculateBrandIdentityCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { CampaignsPostsChart } from '@/components/workspace/campaigns-posts-chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTranslations, useLocale } from 'next-intl'
import { SimplifiedBrandModal } from '@/components/forms/brand-dna/simplified-brand-modal'
import { WorkspaceSettingsModal } from '@/components/forms/brand-dna/workspace-settings-modal'
import { toast } from 'sonner'
import { useTour, TourStep } from '@/contexts/tour-context'

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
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
    currentWorkspace,
    updateWorkspaceSearchConfig
  } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts: allSocialAccounts } = useSocialAccounts()
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const locale = useLocale()
  const workspaceId = params.workspaceId as string
  const { startTour } = useTour()
  const tTour = useTranslations('onboarding.tour')

  // Define guided tour steps (cross-page: dashboard → socials → compose → dashboard)
  const composePath = `/workspace/${workspaceId}/compose`
  const dashboardPath = `/workspace/${workspaceId}/dashboard`
  const socialsPath = `/workspace/${workspaceId}/socials`

  const tourSteps: TourStep[] = useMemo(() => [
    // Step 1: Dashboard overview
    {
      id: 'dashboard',
      target: '[data-tour="quick-stats"]',
      title: tTour('steps.dashboard.title'),
      description: tTour('steps.dashboard.description'),
      position: 'bottom' as const,
      action: () => router.push(dashboardPath),
    },
    // Step 2: Datastore card — Google Search Console email
    {
      id: 'datastore',
      target: '[data-tour="datastore-card"]',
      title: tTour('steps.datastore.title'),
      description: tTour('steps.datastore.description'),
      position: 'bottom' as const,
      action: () => router.push(dashboardPath),
    },
    // Step 3: Social connections sidebar item → navigate to socials page
    {
      id: 'socialConnections',
      target: '[data-tour="social-connections"]',
      title: tTour('steps.socialConnections.title'),
      description: tTour('steps.socialConnections.description'),
      position: 'right' as const,
      action: () => router.push(socialsPath),
    },
    // Step 3: Socials page — explain connecting accounts
    {
      id: 'socialsPage',
      target: '[data-tour="socials-page"]',
      title: tTour('steps.socialsPage.title'),
      description: tTour('steps.socialsPage.description'),
      position: 'bottom' as const,
      action: () => router.push(socialsPath),
    },
    // Step 4: Compose sidebar item → navigate to compose page
    {
      id: 'compose',
      target: '[data-tour="compose"]',
      title: tTour('steps.compose.title'),
      description: tTour('steps.compose.description'),
      position: 'right' as const,
      action: () => router.push(composePath),
    },
    // Compose page steps (5–8)
    {
      id: 'composeEditor',
      target: '[data-tour="compose-editor"]',
      title: tTour('steps.composeEditor.title'),
      description: tTour('steps.composeEditor.description'),
      position: 'bottom' as const,
      action: () => router.push(composePath),
    },
    {
      id: 'composeMedia',
      target: '[data-tour="compose-media"]',
      title: tTour('steps.composeMedia.title'),
      description: tTour('steps.composeMedia.description'),
      position: 'top' as const,
      action: () => router.push(composePath),
    },
    {
      id: 'composeSidebar',
      target: '[data-tour="compose-sidebar"]',
      title: tTour('steps.composeSidebar.title'),
      description: tTour('steps.composeSidebar.description'),
      position: 'left' as const,
      action: () => router.push(composePath),
    },
    {
      id: 'composeAiChat',
      target: '[data-tour="ai-chat-input"]',
      title: tTour('steps.composeAiChat.title'),
      description: tTour('steps.composeAiChat.description'),
      position: 'top' as const,
      action: () => router.push(`${composePath}?tab=ai`),
    },
    {
      id: 'composeAiImage',
      target: '[data-tour="ai-create-image"]',
      title: tTour('steps.composeAiImage.title'),
      description: tTour('steps.composeAiImage.description'),
      position: 'top' as const,
      action: () => router.push(`${composePath}?tab=ai`),
    },
    // Back to dashboard steps (9–10)
    {
      id: 'campaigns',
      target: '[data-tour="campaigns"]',
      title: tTour('steps.campaigns.title'),
      description: tTour('steps.campaigns.description'),
      position: 'right' as const,
      action: () => router.push(dashboardPath),
    },
    {
      id: 'calendar',
      target: '[data-tour="calendar"]',
      title: tTour('steps.calendar.title'),
      description: tTour('steps.calendar.description'),
      position: 'right' as const,
      action: () => router.push(dashboardPath),
    },
  ], [tTour, router, composePath, dashboardPath, socialsPath])

  const [hasPendingInvitations, setHasPendingInvitations] = useState<boolean>(false)
  const [showBrandModal, setShowBrandModal] = useState(false)
  const [brandData, setBrandData] = useState<{
    logo?: string;
    colors?: {
      primary?: string;
      secondary?: string;
      accent?: string;
      background?: string;
      textPrimary?: string;
      textSecondary?: string;
    };
    typography?: {
      primaryFont?: string;
      headingFont?: string;
    };
    brandName?: string;
  } | null>(null)
  const [brandWebsite, setBrandWebsite] = useState<string | undefined>(undefined)
  const [searchConfig, setSearchConfig] = useState<SearchConfig | null>(() => {
    // Initialize from localStorage if available
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`datastore-status-${workspaceId}`)
        return stored ? JSON.parse(stored) : null
      } catch {
        return null
      }
    }
    return null
  })
  const [isRefreshingDatastore, setIsRefreshingDatastore] = useState(false)
  const hasFetchedBrandData = useRef(false)
  const getInitialFetchedStatus = (): string | null => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`datastore-fetched-${workspaceId}`)
        return stored || null
      } catch {
        return null
      }
    }
    return null
  }
  const hasFetchedStatusForWorkspace = useRef<string | null>(getInitialFetchedStatus())
  const prevWorkspaceIdRef = useRef<string | undefined>(undefined)
  const prevCurrentWorkspaceIdRef = useRef<string | undefined>(undefined)
  
  // Handle from=onboarding query param (complete onboarding after payment redirect)
  const hasCompletedOnboardingRef = useRef(false)
  useEffect(() => {
    const fromOnboarding = searchParams.get('from') === 'onboarding'

    if (!fromOnboarding || !user || hasCompletedOnboardingRef.current) return

    // Handle onboarding completion - subscription is the source of truth (set by webhook)
    // Just show welcome message and clean up query param
    const completeOnboarding = () => {
      hasCompletedOnboardingRef.current = true
      toast.success('Welcome to Antwork!')

      // Clean up query param
      const newParams = new URLSearchParams(searchParams)
      newParams.delete('from')
      const newUrl = newParams.toString()
        ? `/workspace/${workspaceId}/dashboard?${newParams.toString()}`
        : `/workspace/${workspaceId}/dashboard`
      router.replace(newUrl, { scroll: false })
    }

    completeOnboarding()
  }, [searchParams, router, workspaceId, user])

  // Handle showTour query param — trigger guided tour
  const hasTriggeredTourRef = useRef(false)
  useEffect(() => {
    if (hasTriggeredTourRef.current) return
    const showTour = searchParams.get('showTour') === 'true'
    if (showTour) {
      hasTriggeredTourRef.current = true
      // Force-reset tour completed state when explicitly triggered via URL
      localStorage.removeItem('antwork_tour_completed')
      // Delay slightly to ensure DOM elements are rendered
      setTimeout(() => {
        startTour(tourSteps)
      }, 500)
    }
  }, [searchParams, startTour, tourSteps])

  // Check for showBrand query param and load brand data
  useEffect(() => {
    if (!currentWorkspace || hasFetchedBrandData.current) return

    const shouldShowBrand = searchParams.get('showBrand') === 'true'

    if (shouldShowBrand) {
      hasFetchedBrandData.current = true
      
      // Load brand DNA to check if there's extracted branding
      const loadBrandData = async () => {
        try {
          const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${workspaceId}`)
          
          if (brandDnaDoc.exists()) {
            const brandDna = brandDnaDoc.data() as BrandDNA
            
            // Store website for use in modal
            setBrandWebsite(brandDna.brandIdentity?.website)
            
            // Check if there's branding data
            if (brandDna.brandIdentity?.branding) {
              const branding = brandDna.brandIdentity.branding
              
              // Format for the modal
              const quickBranding = {
                logo: branding.logo,
                colors: branding.colors,
                typography: branding.fonts && branding.fonts.length > 0 ? {
                  primaryFont: branding.fonts[0]?.family,
                  headingFont: branding.fonts[1]?.family,
                } : undefined,
                brandName: brandDna.brandIdentity.brandName,
              }
              
              setBrandData(quickBranding)
              setShowBrandModal(true)
            }
          }
          
          // Remove query param
          const newParams = new URLSearchParams(searchParams)
          newParams.delete('showBrand')
          router.replace(`/workspace/${workspaceId}/dashboard?${newParams.toString()}`, { scroll: false })
        } catch (error) {
          console.error('Error loading brand data:', error)
        }
      }
      
      loadBrandData()
    }
  }, [currentWorkspace, searchParams, workspaceId, router])
  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | '365'>('30')
  const tQuickStats = useTranslations('dashboard.quickStats')
  const tScorecards = useTranslations('dashboard.scorecards')
  const tDatastore = useTranslations('dashboard.scorecards.datastore')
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
  
  // Brand DNA completion data
  const [brandDnaCompletion, setBrandDnaCompletion] = useState<{
    brandIdentity: number
    contentGuidelines: number
  }>({
    brandIdentity: 0,
    contentGuidelines: 0
  })
  const [workspaceSettingsModalOpen, setWorkspaceSettingsModalOpen] = useState(false)
  
  // Get workspace-specific data
  const workspaceCampaigns = useMemo(() => 
    campaigns.filter(c => c.workspaceId === workspaceId),
    [campaigns, workspaceId]
  )
  const workspacePosts = useMemo(() => 
    scheduledPosts.filter(p => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  // Calculate connected social accounts stats
  const socialAccountsStats = useMemo(() => {
    const workspaceAccounts = allSocialAccounts.filter(
      (account) => account.workspaceId === workspaceId && account.isActive
    )
    const platforms = new Set(workspaceAccounts.map(acc => acc.platform))
    return {
      total: workspaceAccounts.length,
      platforms: platforms.size
    }
  }, [allSocialAccounts, workspaceId])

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
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(brandDna)
          
          setBrandDnaCompletion({
            brandIdentity: brandIdentityCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // If no brand DNA exists, all sections are 0% complete
          setBrandDnaCompletion({
            brandIdentity: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA completion:', error)
        setBrandDnaCompletion({
          brandIdentity: 0,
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

  // Fetch fresh datastore status on dashboard load
  const hasFetchedDatastoreRef = useRef<string | null>(null)

  useEffect(() => {
    const workspaceIdChanged = prevWorkspaceIdRef.current !== workspaceId
    const currentWorkspaceIdChanged = prevCurrentWorkspaceIdRef.current !== currentWorkspace?.id

    prevWorkspaceIdRef.current = workspaceId
    prevCurrentWorkspaceIdRef.current = currentWorkspace?.id

    if (!currentWorkspace) {
      setSearchConfig(null)
      return
    }

    // Load from localStorage immediately for fast initial render
    if (workspaceIdChanged || currentWorkspaceIdChanged) {
      // Reset fetch flag when workspace changes
      hasFetchedDatastoreRef.current = null

      if (typeof window !== 'undefined') {
        try {
          const stored = localStorage.getItem(`datastore-status-${workspaceId}`)
          if (stored) {
            setSearchConfig(JSON.parse(stored))
          } else {
            setSearchConfig(currentWorkspace.searchConfig || null)
          }
        } catch {
          setSearchConfig(currentWorkspace.searchConfig || null)
        }
      } else {
        setSearchConfig(currentWorkspace.searchConfig || null)
      }
    }

    // Then fetch fresh status from API if user is available (only once per workspace)
    const fetchFreshStatus = async () => {
      if (!user || !currentWorkspace.searchConfig) return

      // Skip if we already fetched for this workspace
      if (hasFetchedDatastoreRef.current === workspaceId) return
      hasFetchedDatastoreRef.current = workspaceId

      try {
        const token = await user.getIdToken()
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: { 'Authorization': `Bearer ${token}` },
        })

        if (response.ok) {
          const data = await response.json()
          if (data.searchConfig) {
            setSearchConfig(data.searchConfig)
            // Update workspace context so other components (like AI chat) get the fresh status
            updateWorkspaceSearchConfig(data.searchConfig)
            if (typeof window !== 'undefined') {
              localStorage.setItem(`datastore-status-${workspaceId}`, JSON.stringify(data.searchConfig))
            }
          }
        }
      } catch (error) {
        console.error('Error fetching datastore status:', error)
      }
    }

    fetchFreshStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace?.id, workspaceId, user, updateWorkspaceSearchConfig]) // Re-run when workspace, workspaceId, or user changes

  // Function to manually refresh datastore status
  const handleRefreshDatastoreStatus = useCallback(async () => {
    if (!user || !currentWorkspace) return

    setIsRefreshingDatastore(true)

    try {
      const token = await user.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })

      if (response.ok) {
        const data = await response.json()
        if (data.searchConfig) {
          setSearchConfig(data.searchConfig)
          // Update workspace context so other components (like AI chat) get the fresh status
          updateWorkspaceSearchConfig(data.searchConfig)
          // Persist to localStorage
          if (typeof window !== 'undefined') {
            try {
              const workspaceKey = `${workspaceId}-${currentWorkspace.id || 'none'}`
              localStorage.setItem(`datastore-status-${workspaceId}`, JSON.stringify(data.searchConfig))
              localStorage.setItem(`datastore-fetched-${workspaceId}`, workspaceKey)
              hasFetchedStatusForWorkspace.current = workspaceKey
            } catch (error) {
              console.error('Failed to save datastore status to localStorage:', error)
            }
          }
        }
      }
    } catch (error) {
      console.error('Error refreshing datastore status:', error)
    } finally {
      setIsRefreshingDatastore(false)
    }
  }, [user, currentWorkspace, workspaceId, updateWorkspaceSearchConfig])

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
        icon: <Building2 className="h-4 w-4 text-orange-600 dark:text-palette-orange" />
      })
    }
    
    if (brandDnaCompletion.contentGuidelines < 100) {
      sections.push({
        name: 'Content Guidelines',
        completion: brandDnaCompletion.contentGuidelines,
        icon: <FileText className="h-4 w-4 text-purple-600 dark:text-purple-400" />
      })
    }
    
    return sections
  }, [brandDnaCompletion])

  if (!currentWorkspace) return null

  return (
    <>
      {/* Simplified Brand Modal */}
      {brandData && (
        <SimplifiedBrandModal
          open={showBrandModal}
          onOpenChange={setShowBrandModal}
          brandingData={brandData}
          workspaceId={workspaceId}
          website={brandWebsite}
          onSave={() => {
            setShowBrandModal(false)
            // Refresh brand DNA completion
            const loadBrandDnaCompletion = async () => {
              try {
                const brandDnaDoc = await DatabaseService.getDoc(`brand_dna/${workspaceId}`)
                if (brandDnaDoc.exists()) {
                  const brandDna = brandDnaDoc.data() as BrandDNA
                  const brandIdentityCompletion = calculateBrandIdentityCompletion(brandDna)
                  const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(brandDna)
                  setBrandDnaCompletion({
                    brandIdentity: brandIdentityCompletion,
                    contentGuidelines: contentGuidelinesCompletion
                  })
                }
              } catch (error) {
                console.error('Error reloading brand DNA:', error)
              }
            }
            loadBrandDnaCompletion()
          }}
        />
      )}
      <div className="flex-1 overflow-auto p-4 sm:p-6 bg-white dark:bg-palette-dark relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-12" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-40 dark:opacity-12 dark:brightness-0 dark:invert transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-45" />
          {/* Additional ants for more visibility */}
          <Image src="/logo.svg" alt="" width={42} height={42} className="absolute top-[5%] right-[10%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-25" />
          <Image src="/logo.svg" alt="" width={33} height={33} className="absolute top-[50%] left-[5%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-20" />
          <Image src="/logo.svg" alt="" width={27} height={27} className="absolute bottom-[5%] left-[20%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-50" />
          <Image src="/logo.svg" alt="" width={39} height={39} className="absolute top-[35%] left-[35%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-40" />
          <Image src="/logo.svg" alt="" width={31} height={31} className="absolute bottom-[50%] right-[35%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-15" />
          <Image src="/logo.svg" alt="" width={44} height={44} className="absolute top-[80%] left-[15%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={26} height={26} className="absolute bottom-[10%] right-[5%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-45" />
          <Image src="/logo.svg" alt="" width={37} height={37} className="absolute top-[45%] right-[40%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-55" />
          <Image src="/logo.svg" alt="" width={29} height={29} className="absolute bottom-[60%] left-[40%] opacity-30 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-30" />
          <Image src="/logo.svg" alt="" width={41} height={41} className="absolute top-[20%] left-[50%] opacity-35 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-25" />
        </div>

      </div>

            <div className="max-w-[1600px] mx-auto space-y-4 sm:space-y-6 relative z-10">
              {/* Scorecards Section */}
              <div>
                <div className="mb-3 sm:mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white">
                      {currentWorkspace?.name || "Workspace"} {tQuickStats('title')}
                    </h2>
                    <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">{tQuickStats('subtitle')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="date-range" className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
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
                <div data-tour="quick-stats" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-6">
                  {/* Posts Scorecard */}
                  <Link href={`/workspace/${workspaceId}/posts`} className="block">
                    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
                            <FileText className="h-5 w-5 text-green-600 dark:text-green-400" />
                          </div>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('posts.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">{workspacePosts.length}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('posts.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-palette-cream/10 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('posts.published')}</span>
                            <span className="ml-1 font-semibold text-green-600 dark:text-green-400">{publishedPosts}</span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('posts.scheduled')}</span>
                            <span className="ml-1 font-semibold text-blue-600 dark:text-blue-400">{scheduledPostsCount}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Campaign Scorecard */}
                  <Link href={`/workspace/${workspaceId}/campaigns`} className="block">
                    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
                            <Megaphone className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                          </div>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('campaigns.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">{workspaceCampaigns.length}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('campaigns.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-palette-cream/10 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('campaigns.running')}</span>
                            <span className="ml-1 font-semibold text-orange-600 dark:text-palette-orange">{campaignOverviewStats.running}</span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('campaigns.inReview')}</span>
                            <span className="ml-1 font-semibold text-purple-600 dark:text-purple-400">{campaignOverviewStats.inReview}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Connected Social Accounts Scorecard */}
                  <Link href={`/workspace/${workspaceId}/socials`} className="block" data-tour="socials-card">
                    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 cursor-pointer h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
                            <Share2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                          </div>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('socialAccounts.label')}</span>
                        </div>
                        <p className="text-2xl font-bold text-gray-900 dark:text-white mb-1">{socialAccountsStats.total}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{tScorecards('socialAccounts.total')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-palette-cream/10 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('socialAccounts.platforms')}</span>
                            <span className="ml-1 font-semibold text-blue-600 dark:text-blue-400">{socialAccountsStats.platforms}</span>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">{tScorecards('socialAccounts.accounts')}</span>
                            <span className="ml-1 font-semibold text-gray-900 dark:text-white">{socialAccountsStats.total}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </Link>

                  {/* Datastore Scorecard */}
                  <div className="block w-full" data-tour="datastore-card">
                    <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 h-full">
                      <CardContent className="p-4">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex-1 flex items-center gap-2">
                            <button
                              onClick={() => setWorkspaceSettingsModalOpen(true)}
                              className="flex-1 flex items-center justify-between cursor-pointer"
                            >
                              <div className={`p-2 rounded-lg ${
                                searchConfig?.status === 'active' ? 'bg-green-100 dark:bg-green-900/30' :
                                searchConfig?.status === 'indexing' ? 'bg-blue-100 dark:bg-blue-900/30' :
                                searchConfig?.status === 'verification_pending' ? 'bg-amber-100 dark:bg-palette-orange/20' :
                                searchConfig?.status === 'provisioning' ? 'bg-yellow-100 dark:bg-blue-900/30' :
                                searchConfig?.status === 'failed' ? 'bg-red-100 dark:bg-red-900/30' :
                                'bg-gray-100 dark:bg-palette-dark-lighter/50'
                              }`}>
                                <Database className={`h-5 w-5 ${
                                  searchConfig?.status === 'active' ? 'text-green-600 dark:text-green-400' :
                                  searchConfig?.status === 'indexing' ? 'text-blue-600 dark:text-blue-400' :
                                  searchConfig?.status === 'verification_pending' ? 'text-amber-600 dark:text-palette-orange' :
                                  searchConfig?.status === 'provisioning' ? 'text-yellow-600 dark:text-blue-400' :
                                  searchConfig?.status === 'failed' ? 'text-red-600 dark:text-red-400' :
                                  'text-gray-600 dark:text-gray-400'
                                }`} />
                              </div>
                              <span className="text-xs text-gray-500 dark:text-gray-400">{tDatastore('label')}</span>
                            </button>
                            <TooltipProvider delayDuration={200}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-4 w-4 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent className="max-w-xs">
                                  <p className="text-xs mb-2 font-semibold">How the Datastore Works</p>
                                  <p className="text-xs mb-2">
                                    The datastore indexes your website content to enable AI-powered brand search. When active, it allows the AI to:
                                  </p>
                                  <ul className="text-xs space-y-1 list-disc list-inside">
                                    <li>Generate content grounded in your website</li>
                                    <li>Reduce AI hallucinations with verified brand facts</li>
                                    <li>Maintain brand voice consistency</li>
                                    <li>Access real-time information about your products and services</li>
                                  </ul>
                                  <p className="text-xs mt-2 text-gray-400 dark:text-gray-500">
                                    Once verified and indexed, the Brand Search feature in the AI chat will be enabled.
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleRefreshDatastoreStatus()
                            }}
                            disabled={isRefreshingDatastore}
                            className="ml-2 p-1.5 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter rounded transition-colors"
                            title="Refresh datastore status"
                          >
                            <RefreshCw className={`h-4 w-4 text-gray-600 dark:text-gray-400 ${isRefreshingDatastore ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                        <div className="mb-1">
                          <Badge variant="secondary" className={`${
                            searchConfig?.status === 'active' ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300' :
                            searchConfig?.status === 'indexing' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300' :
                            searchConfig?.status === 'verification_pending' ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300' :
                            searchConfig?.status === 'provisioning' ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300' :
                            searchConfig?.status === 'failed' ? 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300' :
                            'bg-gray-100 dark:bg-palette-dark-lighter/50 text-gray-800 dark:text-gray-400'
                          }`}>
                            {searchConfig?.status === 'active' ? tDatastore('active') :
                             searchConfig?.status === 'indexing' ? tDatastore('indexing') :
                             searchConfig?.status === 'verification_pending' ? tDatastore('verificationPending') :
                             searchConfig?.status === 'provisioning' ? tDatastore('provisioning') :
                             searchConfig?.status === 'failed' ? tDatastore('failed') :
                             tDatastore('notConfigured')}
                          </Badge>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{tDatastore('description')}</p>
                        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-palette-cream/10 text-xs text-gray-500 dark:text-gray-400">
                          {searchConfig?.status === 'active' ? tDatastore('statusInfo.active') :
                           searchConfig?.status === 'indexing' ? tDatastore('statusInfo.indexing') :
                           searchConfig?.status === 'verification_pending' ? tDatastore('statusInfo.verificationPending') :
                           searchConfig?.status === 'provisioning' ? tDatastore('statusInfo.provisioning') :
                           searchConfig?.status === 'failed' ? tDatastore('statusInfo.failed') :
                           tDatastore('statusInfo.notConfigured')}
                        </div>
                      </CardContent>
                    </Card>
                  </div>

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
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4 lg:gap-6">
                <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tPublicationStatus('title')}</CardTitle>
                      <TooltipProvider delayDuration={200}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-4 w-4 text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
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
                        <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('published')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300">
                        {publishedPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('scheduled')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300">
                        {scheduledPostsCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-blue-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('drafts')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-yellow-100 dark:bg-blue-900/30 text-yellow-800 dark:text-blue-300">
                        {draftPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tPublicationStatus('failed')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300">
                        {failedPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tRecentActivity('title')}</CardTitle>
                    <CardDescription>{tRecentActivity('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tRecentActivity('postsCreated')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300">
                        {recentActivity}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-orange-600 dark:text-palette-orange" />
                        <span className="text-sm text-gray-500 dark:text-gray-400">{tRecentActivity('upcomingPublications')}</span>
                      </div>
                      <Badge variant="secondary" className="bg-orange-100 dark:bg-palette-orange/20 text-orange-800 dark:text-palette-orange">
                        {upcomingPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                {/* Workspace Invitations Card */}
                <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:shadow-lg transition-all duration-300 flex flex-col opacity-100">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900 dark:text-white">{tPendingActions('title')}</CardTitle>
                    <CardDescription>{tPendingActions('description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 max-h-[280px] overflow-y-auto flex-1">
                    <UserInvitationsBanner />
                    <DomainVerificationBanner searchConfig={searchConfig} workspaceId={workspaceId} />
                    
                    {/* Datastore Verification Pending */}
                    {searchConfig?.status === 'verification_pending' && (
                      <Link
                        href={locale === 'en' ? '/docs/domain-verification' : `/${locale}/docs/domain-verification`}
                        className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/80 hover:border-gray-300 dark:hover:border-palette-cream/20 transition-colors group"
                      >
                        <div className="flex items-center gap-3">
                          <AlertCircle className="h-4 w-4 text-amber-600 dark:text-blue-400" />
                          <div>
                            <div className="text-sm font-medium text-gray-900 dark:text-white">{tPendingActions('domainVerification')}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">{tPendingActions('verifyDomain')} - {searchConfig.domain}</div>
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 text-gray-400 dark:text-gray-500 group-hover:text-gray-600 dark:group-hover:text-white transition-colors" />
                      </Link>
                    )}
                    
                    {/* Incomplete Brand DNA Sections */}
                    {incompleteBrandDnaSections.length > 0 && (
                      <div className={`space-y-3 ${(hasPendingInvitations || searchConfig?.status === 'verification_pending') ? 'pt-4 border-t border-gray-200 dark:border-palette-cream/10' : ''}`}>
                        <div className="text-sm font-medium text-gray-900 dark:text-white mb-2">{tPendingActions('completeBrandProfile')}</div>
                        {incompleteBrandDnaSections.map((section) => {
                          const sectionNameKey = section.name === 'Brand Identity' ? 'brandIdentity' : 
                                               'contentGuidelines'
                          return (
                            <button
                              key={section.name}
                              onClick={() => setWorkspaceSettingsModalOpen(true)}
                              className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/80 hover:border-gray-300 dark:hover:border-palette-cream/20 transition-colors group w-full text-left"
                            >
                              <div className="flex items-center gap-3">
                                {section.icon}
                                <div>
                                  <div className="text-sm font-medium text-gray-900 dark:text-white">{tBrandDna(sectionNameKey)}</div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400">{section.completion} {tPendingActions('complete')}</div>
                                </div>
                              </div>
                              <ArrowRight className="h-4 w-4 text-gray-400 dark:text-gray-500 group-hover:text-gray-600 dark:group-hover:text-white transition-colors" />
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

      {/* Workspace Settings Modal */}
      {currentWorkspace && (
        <WorkspaceSettingsModal
          open={workspaceSettingsModalOpen}
          onOpenChange={setWorkspaceSettingsModalOpen}
          initialTab={1}
        />
      )}

    </>
  )
}

