'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowLeft, Calendar, CalendarDays, Repeat, FileText, Clock, CheckCircle2, AlertCircle, Target, Sparkles, Edit, Trash2, MoreVertical } from 'lucide-react'
import Image from 'next/image'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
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
import { POST_STATUS_COLORS } from '@/lib/status-constants'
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
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'

export default function CampaignDetailsPage() {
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
  
  // Check for active post generation job
  const { activeJob } = useActiveCampaignJob(campaignId)
  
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

  // Get unique platforms from campaign posts (must be before early return)
  const getUniquePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    
    campaignPosts.forEach(post => {
      post.platforms.forEach(platformOrId => {
        // Check if it's already a platform name
        if (supportedPlatforms.includes(platformOrId)) {
          platformSet.add(platformOrId)
        } else {
          // Otherwise, treat it as an account ID and look it up
          const account = socialAccounts.find(acc => acc.id === platformOrId)
          if (account && account.platform) {
            platformSet.add(account.platform)
          }
        }
      })
    })
    
    return Array.from(platformSet)
  }, [campaignPosts, socialAccounts])

  // Show loading while workspace or campaigns are loading
  if (workspaceLoading || campaignsLoading || !currentWorkspace) {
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

  const handleEditCampaign = () => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/edit`)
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
                className="text-palette-navy dark:text-palette-cream hover:bg-palette-gold/10 dark:hover:bg-palette-dark-lighter/50"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                {t('backToCampaigns')}
              </Button>
            </div>

            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <h1 className="text-4xl font-bold text-palette-navy dark:text-palette-cream">{campaign.name}</h1>
                  <Badge 
                    variant="secondary" 
                    className={`${campaignStatus.color} border-gray-200 dark:border-palette-cream/10`}
                  >
                    {campaignStatus.label}
                  </Badge>
                </div>
                {campaign.description && (
                  <p className="text-lg text-palette-navy/70 dark:text-palette-cream/70">{campaign.description}</p>
                )}
              {getUniquePlatforms.length > 0 && (
                <div className="flex items-center gap-4 mt-3">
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
                            width={28}
                            height={28}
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
            <div className="flex items-center gap-2">
              {campaignStatus.status === 'planning' && (
                <Button
                  onClick={() => {
                    router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/plan`)
                  }}
                  className="bg-palette-dark hover:bg-palette-dark/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white font-semibold"
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  {t('editPlan')}
                </Button>
              )}
              {campaignStatus.status === 'in_review' && (
                <Button
                  onClick={() => {
                    router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
                  }}
                  disabled={!!activeJob}
                  className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  title={activeJob ? 'Please wait for post generation to complete' : undefined}
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  {t('viewCampaignReview')}
                </Button>
              )}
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
                    onClick={handleEditCampaign}
                    className="cursor-pointer text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    {t('editCampaign')}
                  </DropdownMenuItem>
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

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-white dark:bg-gray-900/30 rounded-lg flex items-center justify-center border border-gray-200 dark:border-palette-cream/10">
                  <FileText className="h-6 w-6 text-palette-navy dark:text-palette-cream" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{campaignPosts.length}</p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('total')}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.draft.bg} dark:bg-gray-900/30 rounded-lg flex items-center justify-center`}>
                  <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon} dark:text-palette-cream`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{campaignPosts.filter(post => post.status === 'draft').length}</p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('drafts')}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.scheduled.bg} dark:bg-blue-900/30 rounded-lg flex items-center justify-center`}>
                  <Clock className={`h-6 w-6 ${POST_STATUS_COLORS.scheduled.icon} dark:text-blue-500`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}</p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('scheduled')}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.published.bg} dark:bg-green-900/30 rounded-lg flex items-center justify-center`}>
                  <CheckCircle2 className={`h-6 w-6 ${POST_STATUS_COLORS.published.icon} dark:text-green-500`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}</p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('published')}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.failed.bg} dark:bg-red-900/30 rounded-lg flex items-center justify-center`}>
                  <AlertCircle className={`h-6 w-6 ${POST_STATUS_COLORS.failed.icon} dark:text-red-500`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{campaignPosts.filter(post => post.status === 'failed').length}</p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/70">{t('failed')}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Campaign Details (Unified) */}
        <Card className="mb-6 border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy dark:text-palette-cream">{t('campaignDetails')}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-blue-50 dark:bg-blue-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                <CalendarDays className="h-4 w-4 text-blue-600 dark:text-blue-500" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/70 mb-1">{t('startDate')}</p>
                <p className="text-sm text-palette-navy dark:text-palette-cream">
                  {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString(locale, { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : t('notSet')}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-orange-50 dark:bg-orange-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                <Calendar className="h-4 w-4 text-orange-600 dark:text-orange-500" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/70 mb-1">{t('endDate')}</p>
                <p className="text-sm text-palette-navy dark:text-palette-cream">
                  {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString(locale, { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : t('notSet')}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-green-50 dark:bg-green-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                <Repeat className="h-4 w-4 text-green-600 dark:text-green-500" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/70 mb-1">{t('postFrequency')}</p>
                <p className="text-sm text-palette-navy dark:text-palette-cream capitalize">
                  {campaign.postFrequency?.replace('-', ' ') || t('notSet')}
                </p>
              </div>
            </div>
            {campaign.settings.targetAudience && (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-purple-50 dark:bg-purple-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Target className="h-4 w-4 text-purple-600 dark:text-purple-500" />
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/70 mb-1">{t('targetAudience')}</p>
                  <p className="text-sm text-palette-navy dark:text-palette-cream">{campaign.settings.targetAudience}</p>
                </div>
              </div>
            )}
            {campaign.settings.contentTheme && (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-indigo-50 dark:bg-indigo-900/30 rounded-lg flex items-center justify-center flex-shrink-0">
                  <FileText className="h-4 w-4 text-indigo-600 dark:text-indigo-500" />
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 dark:text-palette-cream/70 mb-1">{t('contentTheme')}</p>
                  <p className="text-sm text-palette-navy dark:text-palette-cream">{campaign.settings.contentTheme}</p>
            </div>
          </div>
            )}
          </CardContent>
        </Card>

        {/* Posts Table with Integrated Filters */}
        {/* Always show table if loading, has rows, or filters are applied - this keeps headers visible */}
        {(workspaceLoading || campaignsLoading || sortedRows.length > 0 || statusFilter.length > 0 || platformFilter.length > 0 || searchQuery.trim().length > 0 || statusTab !== 'all') ? (
          <PostsTableView
              rows={sortedRows}
              campaigns={[campaign]}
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
            description={
              campaignStatus.status === 'in_review' 
                ? t('reviewGeneratedPosts')
                : campaignStatus.status === 'planning'
                ? t('viewCampaignPlan')
                : t('scheduleFirstPost')
            }
            action={
              campaignStatus.status === 'in_review' || campaignStatus.status === 'planning'
                ? {
                    label: campaignStatus.status === 'in_review' ? t('viewCampaignReview') : t('viewCampaignPlanButton'),
                    onClick: () => {
                      if (campaignStatus.status === 'in_review') {
                        router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
                      } else {
                        router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/plan`)
                      }
                    },
                    icon: Sparkles,
                  }
                : undefined
            }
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
              className="bg-red-600 text-white hover:bg-red-700 focus:ring-red-600"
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

