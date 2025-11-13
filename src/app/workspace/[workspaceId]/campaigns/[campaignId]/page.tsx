'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useIsMobile } from '@/hooks/use-mobile'
import { ArrowLeft, Calendar, CalendarDays, Repeat, FileText, Clock, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Target, Sparkles, Edit, Trash2, MoreVertical } from 'lucide-react'
import Image from 'next/image'
import { FiltersSearch } from '@/components/ui/filters-search'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { PostsTable } from '@/components/posts/posts-table'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { ScheduledPost } from '@/types/database'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog'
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

export default function CampaignDetailsPage() {
  const params = useParams()
  const router = useRouter()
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
  const isMobile = useIsMobile()
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [sortBy, setSortBy] = React.useState<'date' | 'status'>('date')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')
  const [collapsedGroups, setCollapsedGroups] = React.useState<{
    scheduled: boolean
    published: boolean
    draft: boolean
    failed: boolean
  }>({
    scheduled: false,
    published: false,
    draft: false,
    failed: false
  })
  
  const [showDeleteCampaignDialog, setShowDeleteCampaignDialog] = React.useState(false)
  const [isDeletingCampaign, setIsDeletingCampaign] = React.useState(false)
  
  const campaign = campaigns.find(c => c.id === campaignId)
  const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)
  
  // Handle redirect if campaign not found (after campaigns have loaded)
  React.useEffect(() => {
    if (!workspaceLoading && !campaignsLoading && campaigns.length > 0 && !campaign) {
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceLoading, campaignsLoading, campaigns.length, campaign, router, workspaceId])
  
  const toggleGroup = (group: 'scheduled' | 'published' | 'draft' | 'failed') => {
    setCollapsedGroups(prev => ({
      ...prev,
      [group]: !prev[group]
    }))
  }
  
  // Reset local state when workspace changes
  React.useEffect(() => {
    setSelectedPost(null)
    setSearchQuery('')
    setStatusFilter([])
    setPlatformFilter([])
    setSortBy('date')
    setSortOrder('desc')
  }, [workspaceId])
  
  // Filter posts based on search, status, and platform filters
  const getFilteredPosts = () => {
    const now = new Date()
    let filtered = campaignPosts

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase()
      filtered = filtered.filter(post => 
        post.content?.text?.toLowerCase().includes(query) ||
        post.campaignId?.toLowerCase().includes(query)
      )
    }

    // Status filter
    if (statusFilter.length > 0) {
      filtered = filtered.filter(post => {
        const matchesStatus = statusFilter.some(filterStatus => {
          if (filterStatus === 'scheduled') {
            return post.status === 'scheduled' && post.scheduledFor > now
          } else if (filterStatus === 'published') {
            return post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= now)
          } else {
            return post.status === filterStatus
          }
        })
        return matchesStatus
      })
    }

    // Platform filter
    if (platformFilter.length > 0) {
      const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest', 'discord']
      
      filtered = filtered.filter(post => {
        // Get unique platforms from the post (handles both platform names and account IDs)
        const postPlatforms = new Set<string>()
        for (const platformOrId of post.platforms) {
          // Check if it's already a platform name
          if (supportedPlatforms.includes(platformOrId)) {
            postPlatforms.add(platformOrId)
          } else {
            // Otherwise, treat it as an account ID and look it up
            const account = socialAccounts.find(acc => acc.id === platformOrId)
            if (account && account.platform) {
              postPlatforms.add(account.platform)
            }
          }
        }
        
        // Check if any of the post's platforms match the selected filters
        return platformFilter.some(platform => postPlatforms.has(platform))
      })
    }

    // Sort posts
    return filtered.sort((a, b) => {
      let comparison = 0
      
      switch (sortBy) {
        case 'date':
          comparison = a.scheduledFor.getTime() - b.scheduledFor.getTime()
          break
        case 'status':
          comparison = a.status.localeCompare(b.status)
          break
      }

      return sortOrder === 'asc' ? comparison : -comparison
    })
  }

  const filteredPosts = getFilteredPosts()

  // Group posts by status (always group, even with filters)
  const groupedPosts = React.useMemo(() => {
    const now = new Date()
    const groups: {
      scheduled: ScheduledPost[]
      published: ScheduledPost[]
      draft: ScheduledPost[]
      failed: ScheduledPost[]
    } = {
      scheduled: [],
      published: [],
      draft: [],
      failed: []
    }

    filteredPosts.forEach(post => {
      // Handle scheduled posts that are past their scheduled time
      if (post.status === 'scheduled' && post.scheduledFor > now) {
        groups.scheduled.push(post)
      } else if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= now)) {
        groups.published.push(post)
      } else if (post.status === 'draft') {
        groups.draft.push(post)
      } else if (post.status === 'failed') {
        groups.failed.push(post)
      }
    })

    // Sort each group by date
    // Scheduled: closest date first (ascending)
    groups.scheduled.sort((a, b) => {
      return a.scheduledFor.getTime() - b.scheduledFor.getTime()
    })
    
    // Published, Draft, Failed: newest first (descending)
    groups.published.sort((a, b) => {
      const dateA = a.publishedAt?.getTime() || a.scheduledFor.getTime()
      const dateB = b.publishedAt?.getTime() || b.scheduledFor.getTime()
      return dateB - dateA
    })
    
    groups.draft.sort((a, b) => {
      return b.updatedAt.getTime() - a.updatedAt.getTime()
    })
    
    groups.failed.sort((a, b) => {
      return b.scheduledFor.getTime() - a.scheduledFor.getTime()
    })

    return groups
  }, [filteredPosts])

  // Get unique platforms from campaign posts (must be before early return)
  const getUniquePlatforms = React.useMemo(() => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest', 'discord']
    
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
        <BrandedLoading message="Campaign not found, redirecting..." />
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

  const handlePostClick = (post: ScheduledPost) => {
    // On mobile, navigate to post detail page; on desktop, show preview dialog
    if (isMobile) {
      router.push(`/workspace/${workspaceId}/posts/${post.id}`)
    } else {
      setSelectedPost(post)
    }
  }

  const handleEditPost = (post: ScheduledPost) => {
    setSelectedPost(post)
  }

  const handleDeletePost = (post: ScheduledPost) => {
    setPostToDelete(post)
    setShowDeleteConfirmation(true)
  }

  const handleDeleteConfirm = async () => {
    if (!postToDelete || !user?.uid) return

    setIsDeleting(true)
    try {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: postToDelete.id, userId: user.uid })
      })
      
      if (response.ok) {
        await refreshPosts()
        toast.success('Post deleted successfully')
        setPostToDelete(null)
      } else {
        toast.error('Failed to delete post')
      }
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error('Failed to delete post')
    } finally {
      setIsDeleting(false)
    }
  }

  const campaignStatus = campaign ? getCampaignStatus(campaign) : { status: 'planning', label: 'Planning', color: 'bg-yellow-100 text-yellow-700' }

  const handleDeleteCampaign = async () => {
    if (!campaign || !user?.uid) return

    try {
      setIsDeletingCampaign(true)
      
      const response = await fetch(`/api/campaigns/${campaignId}/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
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
        ? `Campaign and ${result.postsDeleted} associated posts deleted successfully!`
        : 'Campaign deleted successfully!'
      toast.success(successMessage)
      
      // Redirect to campaigns list
      router.push(`/workspace/${workspaceId}/campaigns`)
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to delete campaign')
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
      case 'reddit':
        return '/reddit-logo.svg'
      case 'tiktok':
        return '/tiktok-logo.svg'
      case 'pinterest':
        return '/pinterest-logo.svg'
      case 'discord':
        return '/discord-logo.svg'
      default:
        return null
    }
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header with Back Button */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(`/workspace/${workspaceId}/campaigns`)}
              className="text-palette-navy hover:bg-palette-gold/10"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Campaigns
            </Button>
          </div>

          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h1 className="text-4xl font-bold text-palette-navy">{campaign.name}</h1>
                <Badge 
                  variant="secondary" 
                  className={`${campaignStatus.color} border-gray-200`}
                >
                  {campaignStatus.label}
                </Badge>
              </div>
              {campaign.description && (
                <p className="text-lg text-palette-navy/70">{campaign.description}</p>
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
                          <span className="text-sm font-semibold text-gray-600">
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
                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold"
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  View Campaign Plan
                </Button>
              )}
              {campaignStatus.status === 'in_review' && (
                <Button
                  onClick={() => {
                    router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
                  }}
                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold"
                >
                  <Sparkles className="h-4 w-4 mr-2" />
                  View Campaign Review
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="border-gray-300 bg-white hover:bg-gray-50"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-white border-gray-300">
                  <DropdownMenuItem
                    onClick={handleEditCampaign}
                    className="cursor-pointer"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit Campaign
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setShowDeleteCampaignDialog(true)}
                    className="cursor-pointer text-red-600 focus:text-red-600"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete Campaign
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                  <FileText className="h-6 w-6 text-palette-navy" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.length}</p>
                  <p className="text-sm text-gray-500">Total</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.draft.bg} rounded-lg flex items-center justify-center`}>
                  <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'draft').length}</p>
                  <p className="text-sm text-gray-500">Drafts</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.scheduled.bg} rounded-lg flex items-center justify-center`}>
                  <Clock className={`h-6 w-6 ${POST_STATUS_COLORS.scheduled.icon}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}</p>
                  <p className="text-sm text-gray-500">Scheduled</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.published.bg} rounded-lg flex items-center justify-center`}>
                  <CheckCircle2 className={`h-6 w-6 ${POST_STATUS_COLORS.published.icon}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}</p>
                  <p className="text-sm text-gray-500">Published</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.failed.bg} rounded-lg flex items-center justify-center`}>
                  <AlertCircle className={`h-6 w-6 ${POST_STATUS_COLORS.failed.icon}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'failed').length}</p>
                  <p className="text-sm text-gray-500">Failed</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Campaign Details (Unified) */}
        <Card className="mb-6 border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy">Campaign Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <CalendarDays className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Start Date</p>
                <p className="text-sm text-palette-navy">
                  {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : 'Not set'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-orange-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <Calendar className="h-4 w-4 text-orange-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">End Date</p>
                <p className="text-sm text-palette-navy">
                  {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : 'Not set'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-green-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <Repeat className="h-4 w-4 text-green-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Post Frequency</p>
                <p className="text-sm text-palette-navy capitalize">
                  {campaign.postFrequency?.replace('-', ' ') || 'Not set'}
                </p>
              </div>
            </div>
            {campaign.settings.targetAudience && (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-purple-50 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Target className="h-4 w-4 text-purple-600" />
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-1">Target Audience</p>
                  <p className="text-sm text-palette-navy">{campaign.settings.targetAudience}</p>
                </div>
              </div>
            )}
            {campaign.settings.contentTheme && (
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 bg-indigo-50 rounded-lg flex items-center justify-center flex-shrink-0">
                  <FileText className="h-4 w-4 text-indigo-600" />
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-1">Content Theme</p>
                  <p className="text-sm text-palette-navy">{campaign.settings.contentTheme}</p>
            </div>
          </div>
            )}
          </CardContent>
        </Card>

        {/* Filters and Actions */}
        {filteredPosts.length > 0 && (
          <div className="mb-6 space-y-4">
            <FiltersSearch
              searchPlaceholder="Search posts by content..."
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              statusFilter={{
                options: [
                  { value: 'scheduled', label: 'Scheduled' },
                  { value: 'draft', label: 'Draft' },
                  { value: 'published', label: 'Published' },
                  { value: 'failed', label: 'Failed' },
                ],
                selected: statusFilter,
                onSelectionChange: setStatusFilter,
              }}
              platformFilter={{
                options: [
                  { value: 'x', label: 'X (Twitter)' },
                  { value: 'linkedin', label: 'LinkedIn' },
                  { value: 'facebook', label: 'Facebook' },
                  { value: 'threads', label: 'Threads' },
                  { value: 'youtube', label: 'YouTube' },
                  { value: 'instagram', label: 'Instagram' },
                  { value: 'reddit', label: 'Reddit' },
                  { value: 'tiktok', label: 'TikTok' },
                  { value: 'pinterest', label: 'Pinterest' },
                  { value: 'discord', label: 'Discord' },
                ],
                selected: platformFilter,
                onSelectionChange: setPlatformFilter,
              }}
              sortOptions={[
                { value: 'date-desc', label: 'Date (Newest)' },
                { value: 'date-asc', label: 'Date (Oldest)' },
                { value: 'status-asc', label: 'Status (A-Z)' },
                { value: 'status-desc', label: 'Status (Z-A)' },
              ]}
              sortValue={`${sortBy}-${sortOrder}`}
              onSortChange={(value) => {
                const [field, order] = value.split('-')
                setSortBy(field as 'date' | 'status')
                setSortOrder(order as 'asc' | 'desc')
              }}
              onClearFilters={() => {
                setSearchQuery('')
                setStatusFilter([])
                setPlatformFilter([])
                setSortBy('date')
                setSortOrder('desc')
              }}
              className="mb-4"
            />
          </div>
        )}

        {/* Filtered Posts */}
        {filteredPosts.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No posts yet"
            description={
              campaignStatus.status === 'in_review' 
                ? "Review and approve your generated posts" 
                : campaignStatus.status === 'planning'
                ? "View your campaign plan to manage posts"
                : "Schedule your first post for this campaign to get started"
            }
            action={
              campaignStatus.status === 'in_review' || campaignStatus.status === 'planning'
                ? {
                    label: campaignStatus.status === 'in_review' ? 'View Campaign Review' : 'View Campaign Plan',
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
        ) : (
          <div className="space-y-8">
            {/* Scheduled Posts */}
            {groupedPosts.scheduled.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('scheduled')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <Clock className="h-5 w-5 text-blue-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Scheduled ({groupedPosts.scheduled.length})
                  </h2>
                  {collapsedGroups.scheduled ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.scheduled && (
                  <PostsTable
                    posts={groupedPosts.scheduled}
                    campaigns={[campaign]}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                  />
                )}
              </div>
            )}

            {/* Published Posts */}
            {groupedPosts.published.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('published')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Published ({groupedPosts.published.length})
                  </h2>
                  {collapsedGroups.published ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.published && (
                  <PostsTable
                    posts={groupedPosts.published}
                    campaigns={[campaign]}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                  />
                )}
              </div>
            )}

            {/* Draft Posts */}
            {groupedPosts.draft.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('draft')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <FileText className="h-5 w-5 text-gray-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Drafts ({groupedPosts.draft.length})
                  </h2>
                  {collapsedGroups.draft ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.draft && (
                  <PostsTable
                    posts={groupedPosts.draft}
                    campaigns={[campaign]}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                  />
                )}
              </div>
            )}

            {/* Failed Posts */}
            {groupedPosts.failed.length > 0 && (
              <div>
                <button
                  onClick={() => toggleGroup('failed')}
                  className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                >
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <h2 className="text-lg font-semibold text-palette-navy flex-1">
                    Failed ({groupedPosts.failed.length})
                  </h2>
                  {collapsedGroups.failed ? (
                    <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                  ) : (
                    <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                  )}
                </button>
                {!collapsedGroups.failed && (
          <PostsTable
                    posts={groupedPosts.failed}
            campaigns={[campaign]}
            onPostClick={handlePostClick}
            onEditPost={handleEditPost}
            onDeletePost={handleDeletePost}
                  />
                )}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={campaign}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={() => {
            setPostToDelete(selectedPost)
            setShowDeleteConfirmation(true)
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
        <AlertDialogContent className="bg-white border border-gray-300">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-lg font-semibold text-palette-navy">
              <Trash2 className="h-5 w-5 text-red-600" />
              Delete Campaign
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-gray-600 pt-2">
              Are you sure you want to delete &quot;{campaign?.name}&quot;? This will also delete all associated posts. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel 
              disabled={isDeletingCampaign}
              className="border-gray-300 hover:bg-gray-50"
            >
              Cancel
            </AlertDialogCancel>
            <Button
              onClick={handleDeleteCampaign}
              disabled={isDeletingCampaign}
              className="bg-red-600 text-white hover:bg-red-700 focus:ring-red-600"
            >
              {isDeletingCampaign ? 'Deleting...' : 'Delete Campaign'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

