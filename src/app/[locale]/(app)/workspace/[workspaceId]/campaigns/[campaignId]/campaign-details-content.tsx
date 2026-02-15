'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowLeft, FileText, Trash2, MoreVertical, Lightbulb, Eye, Clock, PlayCircle, CheckCircle2, CalendarDays, Repeat, Target } from 'lucide-react'
import Image from 'next/image'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { PostsTableView } from '@/components/posts/tables/posts-table-view'
import { BrandedLoading } from '@/components/ui/branded-loading'
import {
  PostPlatformRow,
  getPostPlatformAccounts,
  getPostOverallStatus
} from '@/components/posts/shared/table-utils'
import { EmptyState } from '@/components/ui/empty-state'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

import { getCampaignStatus } from '@/lib/campaign-status'
import { useActiveCampaignJob } from '@/hooks/use-active-campaign-job'
import { useCampaignPlanStatus } from '@/hooks/use-campaign-plan-status'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { CampaignGenerationStatus } from '@/components/campaigns/campaign-generation-status'

export default function CampaignDetailsContent() {
  const params = useParams()
  const router = useRouter()
  const locale = useLocale()
  const t = useTranslations('campaigns.details')
  const tDelete = useTranslations('campaigns.details.deleteConfirm')
  const tToasts = useTranslations('campaigns.details.toasts')
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string

  const { campaigns, scheduledPosts, refreshPosts, refreshData, currentWorkspace, loading: workspaceLoading, campaignsLoading } = useWorkspace()

  // Refresh data when component mounts or campaignId changes (only once per campaignId)
  React.useEffect(() => {
    if (campaignId && currentWorkspace) {
      refreshPosts()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, currentWorkspace?.id])

  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPost, setMobilePreviewPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPlatform, setMobilePreviewPlatform] = React.useState<string | null>(null)
  const [mobilePreviewAccount, setMobilePreviewAccount] = React.useState<SocialAccount | null>(null)
  const [mobilePreviewPlatformAccounts, setMobilePreviewPlatformAccounts] = React.useState<Array<{ platform: string; account: SocialAccount | null }> | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusTab, setStatusTab] = React.useState<'draft' | 'scheduled' | 'published' | 'failed' | 'all'>('all')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'platform' | 'created'>('date')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')

  const [showDeleteCampaignDialog, setShowDeleteCampaignDialog] = React.useState(false)
  const [isDeletingCampaign, setIsDeletingCampaign] = React.useState(false)
  const [isTableRefreshing, setIsTableRefreshing] = React.useState(false)
  const [hasInitiallyLoaded, setHasInitiallyLoaded] = React.useState(false)

  // Check for active post generation job
  const { activeJob } = useActiveCampaignJob(campaignId)

  // Check for plan and post generation status (for background generation)
  const {
    planGenerationStatus,
    planGenerationError,
    isPlanGenerating,
    hasPlanFailed,
    isPlanCompleted,
    // Post generation
    postGenerationStatus,
    postGenerationError,
    postGenerationProgress,
    isPostGenerating,
    hasPostFailed,
    isPostCompleted,
  } = useCampaignPlanStatus(campaignId)

  // Track previous generation states to detect transitions (not just current state)
  const prevPlanGeneratingRef = React.useRef(false)
  const prevPostGeneratingRef = React.useRef(false)

  // Show toast when plan generation completes successfully (only on transition)
  React.useEffect(() => {
    if (prevPlanGeneratingRef.current && isPlanCompleted) {
      toast.success(t('planGenerationCompleted'), {
        action: {
          label: t('viewPlan'),
          onClick: () => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/topics`)
        }
      })
    }
    prevPlanGeneratingRef.current = isPlanGenerating
  }, [isPlanCompleted, isPlanGenerating, router, workspaceId, campaignId, t])

  // Show toast when post generation completes successfully (only on transition)
  React.useEffect(() => {
    // Only show toast if we were previously generating and now completed
    if (prevPostGeneratingRef.current && isPostCompleted) {
      toast.success(t('postGenerationCompleted'), {
        action: {
          label: t('viewReview'),
          onClick: () => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
        }
      })
      // Refresh posts data
      refreshPosts?.()
    }
    // Track the current generating state for next render
    prevPostGeneratingRef.current = isPostGenerating
  }, [isPostCompleted, isPostGenerating, router, workspaceId, campaignId, t, refreshPosts])

  // Track initial load completion
  React.useEffect(() => {
    if (!campaignsLoading && currentWorkspace && !hasInitiallyLoaded) {
      setHasInitiallyLoaded(true)
    }
  }, [campaignsLoading, currentWorkspace, hasInitiallyLoaded])

  // Refresh posts in real-time as they are generated (only while user is viewing the page)
  // Initialize with null to indicate "not yet tracking" - this prevents refreshes when navigating to the page
  const prevProgressRef = React.useRef<number | null>(null)
  React.useEffect(() => {
    const currentProgress = postGenerationProgress?.current ?? 0

    // If not generating, reset tracking so we start fresh next time
    if (!isPostGenerating) {
      prevProgressRef.current = null
      return
    }

    // If this is our first observation while generating, just record it (don't refresh)
    // This handles the case where user navigates to page mid-generation
    if (prevProgressRef.current === null) {
      prevProgressRef.current = currentProgress
      return
    }

    // Only refresh if progress has increased (a new post was created while user is viewing)
    if (currentProgress > prevProgressRef.current) {
      console.log(`[CampaignDetails] New post generated (${currentProgress}/${postGenerationProgress?.total}), refreshing posts...`)
      // Use table-only refresh to show skeleton in table, not full page loading
      setIsTableRefreshing(true)
      refreshPosts?.().finally(() => {
        setIsTableRefreshing(false)
      })
    }

    // Update the ref for next comparison
    prevProgressRef.current = currentProgress
    // postGenerationProgress is an object; we intentionally depend only on .current and .total (primitives)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postGenerationProgress?.current, postGenerationProgress?.total, isPostGenerating, refreshPosts])

  const campaign = campaigns.find(c => c.id === campaignId)
  const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)

  // Handle redirect if campaign not found (after campaigns have loaded)
  React.useEffect(() => {
    if (!workspaceLoading && !campaignsLoading && campaigns.length > 0 && !campaign) {
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceLoading, campaignsLoading, campaigns.length, campaign, router, workspaceId])

  // Reset local state when workspace changes
  React.useEffect(() => {
    setSelectedPost(null)
    setMobilePreviewPost(null)
    setMobilePreviewPlatform(null)
    setMobilePreviewAccount(null)
    setMobilePreviewPlatformAccounts(null)
    setSearchQuery('')
    setStatusTab('all')
    setStatusFilter([])
    setPlatformFilter([])
    setSortBy('date')
    setSortOrder('desc')
  }, [workspaceId])

  // Update statusFilter when statusTab changes
  React.useEffect(() => {
    if (statusTab === 'all') {
      setStatusFilter([])
    } else {
      setStatusFilter([statusTab])
    }
  }, [statusTab])

  // Convert posts to PostsTableView format
  const convertPostsToRows = React.useCallback((posts: ScheduledPost[]) => {
    return posts.map(post => {
      const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
      // Pass platformAccounts to ensure we check ALL target accounts, including multiple accounts of the same platform
      const overallStatus = getPostOverallStatus(post, socialAccounts, platformAccounts)

      return {
        post,
        platform: 'multiple',
        account: null,
        platformStatus: overallStatus,
        platformAccounts
      } as PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }
    })
  }, [socialAccounts])

  // Convert all campaign posts to rows first
  const allRows = React.useMemo(() => {
    return convertPostsToRows(campaignPosts)
  }, [campaignPosts, convertPostsToRows])

  // Filter rows based on search, status, and platform filters
  const filteredRows = React.useMemo(() => {
    return allRows.filter(row => {
      const { post, platformStatus, platformAccounts } = row

      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase()
        const matchesSearch =
          post.content?.text?.toLowerCase().includes(query) ||
          post.campaignId?.toLowerCase().includes(query)
        if (!matchesSearch) return false
      }

      // Status filter - always applied since we have tabs
      if (statusFilter.length > 0) {
        let matchesStatus = false
        for (const status of statusFilter) {
          if (status === 'scheduled' && platformStatus === 'scheduled') {
            matchesStatus = true
            break
          } else if (status === 'draft' && platformStatus === 'draft') {
            matchesStatus = true
            break
          } else if (status === 'published' && platformStatus === 'success') {
            matchesStatus = true
            break
          } else if (status === 'failed' && platformStatus === 'failed') {
            matchesStatus = true
            break
          }
        }
        if (!matchesStatus) return false
      }

      // Platform filter - for posts view, check if post has any matching platform
      if (platformFilter.length > 0) {
        const postPlatforms = platformAccounts || []
        const hasMatchingPlatform = postPlatforms.some((pa: { platform: string }) =>
          platformFilter.includes(pa.platform)
        )
        if (!hasMatchingPlatform) return false
      }

      return true
    })
  }, [allRows, searchQuery, statusFilter, platformFilter])

  // Sort rows
  const sortedRows = React.useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let comparison = 0

      switch (sortBy) {
        case 'date':
          comparison = a.post.scheduledFor.getTime() - b.post.scheduledFor.getTime()
          break
        case 'created':
          const createdAtA = a.post.createdAt?.getTime() || 0
          const createdAtB = b.post.createdAt?.getTime() || 0
          comparison = createdAtA - createdAtB
          break
        case 'status':
          comparison = a.platformStatus.localeCompare(b.platformStatus)
          break
        case 'platform':
          // For posts view, compare by number of platforms
          const platformsA = a.platformAccounts?.length || 0
          const platformsB = b.platformAccounts?.length || 0
          comparison = platformsA - platformsB
          break
      }

      return sortOrder === 'asc' ? comparison : -comparison
    })
  }, [filteredRows, sortBy, sortOrder])

  // Calculate stats for grouping (based on all rows, not filtered)
  const stats = React.useMemo(() => {
    return {
      total: allRows.length,
      drafts: allRows.filter(row => row.platformStatus === 'draft').length,
      scheduled: allRows.filter(row => row.platformStatus === 'scheduled').length,
      published: allRows.filter(row => row.platformStatus === 'success').length,
      failed: allRows.filter(row => row.platformStatus === 'failed').length,
    }
  }, [allRows])

  // Get unique platforms from campaign settings first, then posts as fallback
  const getUniquePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']

    // First, get platforms from campaign settings (always available)
    const settingsPlatforms = campaign?.settings?.platforms || []
    settingsPlatforms.forEach(p => {
      if (supportedPlatforms.includes(p)) {
        platformSet.add(p)
      }
    })

    // Also check posts for any additional platforms
    campaignPosts.forEach(post => {
      post.platforms.forEach(platformOrId => {
        if (supportedPlatforms.includes(platformOrId)) {
          platformSet.add(platformOrId)
        } else {
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account && account.platform) {
            platformSet.add(account.platform)
          }
        }
      })
    })

    return Array.from(platformSet)
  }, [campaign?.settings?.platforms, campaignPosts, socialAccounts])

  // Show loading only on initial page load, not during table refreshes
  // Once we've initially loaded, subsequent refreshes show skeleton in table only
  if ((workspaceLoading || (campaignsLoading && !hasInitiallyLoaded)) || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  // If campaigns have loaded but this campaign doesn't exist, show redirect message
  if (!workspaceLoading && !campaignsLoading && campaigns.length > 0 && !campaign) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading message={t('campaignNotFound')} />
      </div>
    )
  }

  // If no campaign found and we're still waiting for campaigns to load, show loading
  if (!campaign) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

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


  const handleEditPost = (post: ScheduledPost) => {
    // Navigate to compose page with post ID to edit
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
  }

  const handleReusePost = (post: ScheduledPost) => {
    // Navigate to compose page with post ID and reuse flag to duplicate the post
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
  }

  const handleDeletePost = (post: ScheduledPost) => {
    setPostToDelete(post)
    setShowDeleteConfirmation(true)
  }

  const handleRowClick = (post: ScheduledPost) => {
    setSelectedPost(post)
  }

  const handleSortChange = (column: 'date' | 'status' | 'platform' | 'created') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  const handleDeleteConfirm = async () => {
    if (!postToDelete || !user?.uid) return

    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ postId: postToDelete.id, userId: user.uid })
      })

      if (response.ok) {
        await refreshPosts()
        toast.success(tToasts('postDeleted'))
        setPostToDelete(null)
      } else {
        toast.error(tToasts('postDeleteFailed'))
      }
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(tToasts('postDeleteFailed'))
    } finally {
      setIsDeleting(false)
    }
  }

  const campaignStatus = campaign ? getCampaignStatus(campaign) : { status: 'planning', label: 'Planning', color: 'bg-yellow-100 dark:bg-blue-900/30 text-yellow-700 dark:text-blue-300' }

  // Helper to parse Firestore dates (handles various formats)
  const parseFirestoreDate = (date: unknown): Date | null => {
    if (!date) return null
    if (date instanceof Date) return date
    if (typeof date === 'object' && date !== null && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
      return (date as { toDate: () => Date }).toDate()
    }
    if (typeof date === 'object' && date !== null && 'seconds' in date) {
      const ts = date as { seconds: number; nanoseconds?: number }
      return new Date(ts.seconds * 1000 + (ts.nanoseconds || 0) / 1000000)
    }
    if (typeof date === 'object' && date !== null && '_seconds' in date) {
      const ts = date as { _seconds: number; _nanoseconds?: number }
      return new Date(ts._seconds * 1000 + (ts._nanoseconds || 0) / 1000000)
    }
    if (typeof date === 'string' || typeof date === 'number') {
      const parsed = new Date(date)
      if (!isNaN(parsed.getTime())) return parsed
    }
    return null
  }

  // Calculate campaign duration and format helpers
  const startDate = parseFirestoreDate(campaign?.startDate)
  const endDate = parseFirestoreDate(campaign?.endDate)
  const durationDays = startDate && endDate
    ? Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
    : null

  const formatDate = (date: Date) => {
    return date.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  const formatFrequency = (frequency: string | undefined) => {
    if (!frequency) return t('notSet')
    return frequency
      .replace(/[-_]/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  }

  const handleDeleteCampaign = async () => {
    if (!campaign || !user?.uid) return

    try {
      setIsDeletingCampaign(true)

      const token = await user.getIdToken()
      const response = await fetch(`/api/campaigns/${campaignId}/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }))
        throw new Error(errorData.error || 'Failed to delete campaign')
      }

      const result = await response.json()

      await refreshData()

      const successMessage = result.postsDeleted > 0
        ? tToasts('campaignDeletedWithPosts', { count: result.postsDeleted })
        : tToasts('campaignDeleted')
      toast.success(successMessage)

      // Redirect to campaigns list
      router.push(`/workspace/${workspaceId}/campaigns`)
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error(error instanceof Error ? error.message : tToasts('campaignDeleteFailed'))
    } finally {
      setIsDeletingCampaign(false)
      setShowDeleteCampaignDialog(false)
    }
  }

  // Get platform logo path
  const getPlatformLogo = (platform: string): string | null => {
    switch (platform) {
      case 'linkedin':
        return '/linkedin-logo.svg'
      case 'x':
        return '/x-logo.svg'
      case 'facebook':
        return '/facebook-logo.svg'
      case 'threads':
        return '/threads-logo.webp'
      case 'youtube':
        return '/youtube-logo.svg'
      case 'instagram':
        return '/instagram-logo.png'
      case 'tiktok':
        return '/tiktok-logo.svg'
      case 'pinterest':
        return '/pinterest-logo.svg'
      default:
        return null
    }
  }

  return (
    <>
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="max-w-[1600px] mx-auto p-6 md:p-8">
          {/* Header with Back Button */}
          <div className="mb-8">
            <div className="flex items-center gap-2 mb-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns`)}
                className="text-palette-navy dark:text-palette-cream hover:bg-gray-100 hover:text-black dark:hover:bg-palette-dark-lighter/50 dark:hover:text-palette-cream"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                {t('backToCampaigns')}
              </Button>
            </div>

            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <h1 className="text-4xl font-bold text-palette-navy dark:text-palette-cream">{campaign.name}</h1>
                  {getUniquePlatforms.length > 0 && (
                    <div className="flex items-center gap-3">
                      {getUniquePlatforms.map((platform) => {
                        const logoPath = getPlatformLogo(platform)
                        return (
                          <div
                            key={platform}
                            className="flex items-center justify-center"
                            title={platform.charAt(0).toUpperCase() + platform.slice(1)}
                          >
                            {logoPath ? (
                              <Image
                                src={logoPath}
                                alt={platform}
                                width={24}
                                height={24}
                                className="object-contain"
                              />
                            ) : (
                              <span className="text-sm font-semibold text-gray-600 dark:text-palette-cream/70">
                                {platform.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
                {/* Campaign Date & Frequency Info */}
                <div className="flex items-center gap-4 mb-2 text-sm text-gray-500 dark:text-palette-cream/60">
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="h-4 w-4" />
                    <span>
                      {startDate ? formatDate(startDate) : t('notSet')} - {endDate ? formatDate(endDate) : t('notSet')}
                    </span>
                    {durationDays && (
                      <span className="text-gray-400 dark:text-palette-cream/40">({durationDays} {durationDays === 1 ? t('day') : t('days')})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Repeat className="h-4 w-4" />
                    <span>{formatFrequency(campaign.settings?.postingFrequency || campaign.postFrequency)}</span>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 text-sm font-medium mb-2">
                  {campaignStatus.status === 'planning' && (
                    <>
                      <Lightbulb className="h-4 w-4 text-yellow-600 dark:text-yellow-500" />
                      <span className="text-yellow-600 dark:text-yellow-500">{campaignStatus.label}</span>
                    </>
                  )}
                  {campaignStatus.status === 'in_review' && (
                    <>
                      <Eye className="h-4 w-4 text-purple-600 dark:text-purple-500" />
                      <span className="text-purple-600 dark:text-purple-500">{campaignStatus.label}</span>
                    </>
                  )}
                  {campaignStatus.status === 'scheduled' && (
                    <>
                      <Clock className="h-4 w-4 text-blue-600 dark:text-blue-500" />
                      <span className="text-blue-600 dark:text-blue-500">{campaignStatus.label}</span>
                    </>
                  )}
                  {campaignStatus.status === 'running' && (
                    <>
                      <PlayCircle className="h-4 w-4 text-orange-600 dark:text-orange-500" />
                      <span className="text-orange-600 dark:text-orange-500">{campaignStatus.label}</span>
                    </>
                  )}
                  {campaignStatus.status === 'completed' && (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-500" />
                      <span className="text-green-600 dark:text-green-500">{campaignStatus.label}</span>
                    </>
                  )}
                </div>
                {(() => {
                  // Get goals from settings.goals array, or fall back to description
                  const settingsGoals = (campaign.settings as Record<string, unknown>)?.goals as string[] | undefined
                  const goals = settingsGoals && settingsGoals.length > 0
                    ? settingsGoals
                    : campaign.description
                      ? campaign.description.split(/(?<=\))\s*(?=[A-Z])|(?<=\.)\s+(?=[A-Z])/).filter(Boolean).map(g => g.trim())
                      : []
                  return goals.length > 0 ? (
                    <div className="flex flex-wrap gap-2 mt-1">
                      {goals.map((goal, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1.5 text-sm text-palette-navy/70 dark:text-palette-cream/70 bg-gray-100 dark:bg-palette-cream/[0.06] px-3 py-1.5 rounded-lg w-fit"
                        >
                          <Target className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0" />
                          {goal}
                        </span>
                      ))}
                    </div>
                  ) : null
                })()}
            </div>
            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                  <DropdownMenuItem
                    onClick={() => setShowDeleteCampaignDialog(true)}
                    className="cursor-pointer text-red-600 dark:text-red-500 focus:text-red-600 dark:focus:text-red-500 hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    {t('deleteCampaign')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>


        {/* Campaign Generation Status Cards */}
        <CampaignGenerationStatus
          campaign={campaign}
          workspaceId={workspaceId}
          planGenerationStatus={planGenerationStatus}
          planGenerationError={planGenerationError}
          isPlanGenerating={isPlanGenerating}
          hasPlanFailed={hasPlanFailed}
          isPlanCompleted={isPlanCompleted}
          postGenerationStatus={postGenerationStatus}
          postGenerationError={postGenerationError}
          postGenerationProgress={postGenerationProgress}
          isPostGenerating={isPostGenerating}
          hasPostFailed={hasPostFailed}
          isPostCompleted={isPostCompleted}
          t={t}
        />

        {/* Posts Table with Integrated Filters */}
        {/* Always show table if loading, has rows, filters applied, or posts are being generated - this keeps headers visible */}
        {(workspaceLoading || campaignsLoading || isPostGenerating || sortedRows.length > 0 || statusFilter.length > 0 || platformFilter.length > 0 || searchQuery.trim().length > 0 || statusTab !== 'all') ? (
          <PostsTableView
              rows={sortedRows}
              campaigns={[campaign]}
              loading={isTableRefreshing || isPostGenerating}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortChange={handleSortChange}
              onPreviewClick={handlePreviewClick}
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
              onReusePost={handleReusePost}
              onRowClick={handleRowClick}
              statusTab={statusTab}
              stats={stats}
              onStatusTabChange={setStatusTab}
              platformFilter={platformFilter}
              onPlatformFilterChange={setPlatformFilter}
            />
        ) : (
          <EmptyState
            icon={FileText}
            title={t('noPostsYet')}
            description={t('noPostsYetDescription')}
          />
        )}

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

      {/* Post Details Modal */}
      {selectedPost && (
        <PostDetailsModal
          post={selectedPost}
          campaign={campaign}
          socialAccounts={socialAccounts}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={(open) => {
          setShowDeleteConfirmation(open)
          if (!open) {
            setPostToDelete(null)
          }
        }}
        onConfirm={async () => {
          await handleDeleteConfirm()
          setShowDeleteConfirmation(false)
        }}
        isDeleting={isDeleting}
      />

      {/* Delete Campaign Confirmation Dialog */}
      <AlertDialog open={showDeleteCampaignDialog} onOpenChange={setShowDeleteCampaignDialog}>
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy dark:text-palette-cream">
              <Trash2 className="h-5 w-5 text-red-600 dark:text-red-500" />
              {tDelete('title')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-gray-600 dark:text-palette-cream/70 pt-2">
              {tDelete('description', { name: campaign?.name || '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeletingCampaign}
              className="border-gray-300 dark:border-palette-cream/10 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 text-palette-dark dark:text-palette-cream"
            >
              {tDelete('cancel')}
            </AlertDialogCancel>
            <Button
              onClick={handleDeleteCampaign}
              disabled={isDeletingCampaign}
              className="bg-red-600 text-white focus:ring-red-600"
            >
              {isDeletingCampaign ? tDelete('deleting') : tDelete('delete')}
            </Button>
          </AlertDialogFooter>
          </AlertDialogContent>
      </AlertDialog>
      </div>

      {/* Post Generation Loading Overlay - Rendered outside overflow container */}
      {activeJob && (
        <CampaignGenerationOverlay
          open={true}
          totalPosts={activeJob.total}
          currentCount={activeJob.completed}
        />
      )}
    </>
  )
}
