'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  Edit,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  X,
  Eye,
  ExternalLink
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { MobilePreviewDialog } from '@/components/posts/mobile-preview-dialog'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { CorporateButton } from '@/components/ui/corporate-button'
import { PageHeader } from '@/components/ui/page-header'
import { ScheduledPost, SocialAccount, PlatformError } from '@/types/database'
import { toast } from 'sonner'
import { FiltersSearch } from '@/components/ui/filters-search'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import Image from 'next/image'
import { Play } from 'lucide-react'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'

// Helper function to detect if a media URL is a video
const isVideoUrl = (url: string): boolean => {
  // Extract path from Firebase Storage URL if needed
  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
  
  // Check for video extensions
  const videoExtensions = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i
  return videoExtensions.test(path) || videoExtensions.test(url)
}

// Helper function to get platform status
const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | 'scheduled' | 'draft' => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  // If post is draft, all platforms are draft
  if (post.status === 'draft') return 'draft'
  
  // If post is scheduled and not yet published, check if platform has status
  if (post.status === 'scheduled' && post.scheduledFor > new Date()) {
    if (!status) return 'scheduled'
  }
  
  // Handle string status
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  // Handle object status
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  // If post is published but platform status is not set, assume success
  if (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= new Date())) {
    return 'success'
  }
  
  return 'scheduled'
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
    default:
      return null
  }
}

// Get platform display name
const getPlatformDisplayName = (platform: string): string => {
  switch (platform) {
    case 'x':
      return 'X (Twitter)'
    case 'linkedin':
      return 'LinkedIn'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube'
    case 'instagram':
      return 'Instagram'
    case 'reddit':
      return 'Reddit'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform
  }
}

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()
  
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

// Type for expanded post rows
interface PostPlatformRow {
  post: ScheduledPost
  platform: string
  account: SocialAccount | null
  platformStatus: 'success' | 'failed' | 'scheduled' | 'draft'
}

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace, loading, campaignsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  
  // State management
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPost, setMobilePreviewPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPlatform, setMobilePreviewPlatform] = React.useState<string | null>(null)
  const [mobilePreviewAccount, setMobilePreviewAccount] = React.useState<SocialAccount | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'platform'>('date')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')
  const [currentPage, setCurrentPage] = React.useState(1)
  const [rowsPerPage, setRowsPerPage] = React.useState(25)

  // Reset local state when workspace changes
  React.useEffect(() => {
    setSearchQuery('')
    setStatusFilter([])
    setPlatformFilter([])
    setCampaignFilter([])
    setSelectedPost(null)
  }, [workspaceId])

  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Expand posts into rows (one per platform/account)
  const expandedRows = React.useMemo(() => {
    const rows: PostPlatformRow[] = []
    
    workspacePosts.forEach(post => {
      const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
      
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
  }, [workspacePosts, socialAccounts])

  // Calculate stats from expanded rows (platform-specific counts)
  // Each row represents one post-platform/account combination
  const stats = React.useMemo(() => {
    return {
      total: expandedRows.length, // Total rows (post x platform/account combinations)
      drafts: expandedRows.filter(row => row.platformStatus === 'draft').length,
      scheduled: expandedRows.filter(row => row.platformStatus === 'scheduled').length,
      published: expandedRows.filter(row => row.platformStatus === 'success').length,
      failed: expandedRows.filter(row => row.platformStatus === 'failed').length,
    }
  }, [expandedRows])

  // Filter rows
  const filteredRows = React.useMemo(() => {
    return expandedRows.filter(row => {
      const { post, platform, platformStatus } = row
      
      // Search filter
      if (searchQuery && !post.content.text.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false
      }

      // Status filter - now based on platform-specific status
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

      // Platform filter
      if (platformFilter.length > 0 && !platformFilter.includes(platform)) {
        return false
      }

      // Campaign filter
      if (campaignFilter.length > 0 && (!post.campaignId || !campaignFilter.includes(post.campaignId))) {
        return false
      }

      return true
    })
  }, [expandedRows, searchQuery, statusFilter, platformFilter, campaignFilter])

  // Sort rows - group by post ID first, then sort within groups
  const sortedRows = React.useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      // First, group by post ID - keep rows from the same post together
      const postComparison = a.post.id.localeCompare(b.post.id)
      if (postComparison !== 0) {
        // Different posts - sort by the selected criteria
        let comparison = 0
        
        switch (sortBy) {
          case 'date':
            comparison = a.post.scheduledFor.getTime() - b.post.scheduledFor.getTime()
            break
          case 'status':
            comparison = a.platformStatus.localeCompare(b.platformStatus)
            break
          case 'platform':
            comparison = a.platform.localeCompare(b.platform)
            break
        }
        
        return sortOrder === 'asc' ? comparison : -comparison
      }
      
      // Same post - sort by platform/account within the post group
      const platformComparison = a.platform.localeCompare(b.platform)
      if (platformComparison !== 0) {
        return platformComparison
      }
      
      // Same platform - sort by account name if available
      const accountA = a.account?.accountName || ''
      const accountB = b.account?.accountName || ''
      return accountA.localeCompare(accountB)
    })
  }, [filteredRows, sortBy, sortOrder])

  // Count how many platforms/accounts each post has and assign colors
  const { postPlatformCounts, postColorMap } = React.useMemo(() => {
    const counts = new Map<string, number>()
    const colorMap = new Map<string, string>()
    const seenPostIds = new Set<string>()
    
    // Color palette for LEFT border only - alternating between yellow and dark blue
    const colors = [
      'border-l-yellow-400',
      'border-l-blue-900',
    ]
    
    let colorIndex = 0
    
    sortedRows.forEach(row => {
      const postId = row.post.id
      counts.set(postId, (counts.get(postId) || 0) + 1)
      
      // Assign a color to each unique post ID sequentially
      if (!seenPostIds.has(postId)) {
        seenPostIds.add(postId)
        colorMap.set(postId, colors[colorIndex % colors.length])
        colorIndex++
      }
    })
    
    return { postPlatformCounts: counts, postColorMap: colorMap }
  }, [sortedRows])

  // Pagination calculations
  const totalPages = Math.ceil(sortedRows.length / rowsPerPage)
  const startIndex = (currentPage - 1) * rowsPerPage
  const endIndex = startIndex + rowsPerPage
  const paginatedRows = sortedRows.slice(startIndex, endIndex)

  // Reset to page 1 when filters change or rows per page changes
  React.useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, statusFilter, platformFilter, campaignFilter, sortBy, sortOrder, rowsPerPage])

  const handlePreviewClick = (row: PostPlatformRow, e: React.MouseEvent) => {
    e.stopPropagation()
    setMobilePreviewPost(row.post)
    setMobilePreviewPlatform(row.platform)
    setMobilePreviewAccount(row.account)
  }

  const handleViewPost = (post: ScheduledPost, e: React.MouseEvent) => {
    e.stopPropagation()
    router.push(`/workspace/${workspaceId}/posts/${post.id}`)
  }

  const handleLiveUrlClick = (row: PostPlatformRow, e: React.MouseEvent) => {
    e.stopPropagation()
    const url = getPublishedUrl(row)
    if (url) {
      window.open(url, '_blank')
    }
  }

  const getPublishedUrl = (row: PostPlatformRow): string | null => {
    const { post, platform, account } = row
    const platformStatus = post.platformStatus?.[platform as keyof typeof post.platformStatus]
    
    // Handle object status with publishedUrl or postId
    if (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success') {
      const successStatus = platformStatus as { publishedUrl?: string; postId?: string }
      
      // If we have a publishedUrl, use it
      if (successStatus.publishedUrl) {
        return successStatus.publishedUrl
      }
      
      // If we have a postId and account info, try to construct the URL
      if (successStatus.postId && account) {
        const constructedUrl = constructPlatformUrl(platform, successStatus.postId, account)
        return constructedUrl || null
      }
    }
    
    // Handle string status 'success' - check if post is published
    if (platformStatus === 'success' || (post.status === 'published' || (post.status === 'scheduled' && post.scheduledFor <= new Date()))) {
      // If platformStatus is just 'success' string, we might not have URL/postId info
      // But we can check if there's a postId in the object form elsewhere
      // For now, return null if we don't have the necessary info
      return null
    }
    
    return null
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

  const handleHeaderClick = (column: 'date' | 'status' | 'platform') => {
    if (sortBy === column) {
      // Toggle sort order if clicking the same column
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      // Set new column and default to ascending
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  const getSortIcon = (column: 'date' | 'status' | 'platform') => {
    if (sortBy !== column) {
      return <ArrowUpDown className="h-4 w-4 text-gray-400" />
    }
    return sortOrder === 'asc' 
      ? <ArrowUp className="h-4 w-4 text-palette-navy" />
      : <ArrowDown className="h-4 w-4 text-palette-navy" />
  }

  const getStatusIcon = (row: PostPlatformRow) => {
    const { post, platformStatus, platform } = row
    
    if (platformStatus === 'success') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-green-100 group-hover:bg-green-200 transition-colors">
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        </div>
      )
    }
    
    if (platformStatus === 'failed') {
      // Extract error details from platformStatus
      const platformStatusObj = post.platformStatus?.[platform as keyof typeof post.platformStatus]
      let errorMessage = 'Failed to publish'
      let actionableAdvice = ''
      
      if (typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'failed') {
        const errorDetails = platformStatusObj as PlatformError
        errorMessage = errorDetails.errorMessage || 'Failed to publish'
        actionableAdvice = errorDetails.actionableAdvice || ''
      }
      
      const tooltipContent = actionableAdvice 
        ? `${errorMessage}\n\n${actionableAdvice}`
        : errorMessage
      
      return (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center justify-center w-8 h-8 rounded-full bg-red-100 group-hover:bg-red-200 transition-colors cursor-help">
                <X className="h-5 w-5 text-red-600" />
              </div>
            </TooltipTrigger>
            <TooltipContent 
              side="right" 
              className="max-w-xs bg-gray-900 text-white border-gray-700"
            >
              <div className="whitespace-pre-line text-xs">
                {tooltipContent}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )
    }
    
    if (platformStatus === 'draft') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-gray-100 group-hover:bg-gray-200 transition-colors">
          <FileText className="h-5 w-5 text-gray-600" />
        </div>
      )
    }
    
    if (platformStatus === 'scheduled') {
      return (
        <div className="flex items-center justify-center w-8 h-8 rounded-full bg-blue-100 group-hover:bg-blue-200 transition-colors">
          <Clock className="h-5 w-5 text-blue-600" />
        </div>
      )
    }
    
    // For pending - show nothing or a neutral icon
    return <div className="h-8 w-8" />
  }

  const getDateDisplay = (post: ScheduledPost) => {
    if (post.status === 'draft') {
      return `Last edited ${post.updatedAt.toLocaleDateString('en-US', { 
        month: 'short', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })}`
    }
    
    return `${post.scheduledFor.toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric',
      year: 'numeric'
    })} at ${post.scheduledFor.toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit' 
    })}`
  }

  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-[1600px] mx-auto p-6 md:p-8">
        {/* Header */}
        <PageHeader
          title="Posts"
          subtitle={`Manage all posts across ${currentWorkspace.name}`}
          icon={FileText}
          action={
            <CorporateButton 
              onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
            >
              Create Post
            </CorporateButton>
          }
        />

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${POST_STATUS_COLORS.draft.bg} rounded-lg flex items-center justify-center`}>
                  <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon}`} />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {stats.drafts}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {stats.scheduled}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {stats.published}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {stats.failed}
                  </p>
                  <p className="text-sm text-gray-500">Failed</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters and Search */}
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
            ],
            selected: platformFilter,
            onSelectionChange: setPlatformFilter,
          }}
          campaignFilter={{
            options: workspaceCampaigns.map(c => ({ value: c.id, label: c.name })),
            selected: campaignFilter,
            onSelectionChange: setCampaignFilter,
          }}
          sortOptions={[
            { value: 'date-desc', label: 'Date (Newest)' },
            { value: 'date-asc', label: 'Date (Oldest)' },
            { value: 'status-asc', label: 'Status (A-Z)' },
            { value: 'status-desc', label: 'Status (Z-A)' },
            { value: 'platform-asc', label: 'Platform (A-Z)' },
            { value: 'platform-desc', label: 'Platform (Z-A)' },
          ]}
          sortValue={`${sortBy}-${sortOrder}`}
          onSortChange={(value) => {
            const [field, order] = value.split('-')
            setSortBy(field as 'date' | 'status' | 'platform')
            setSortOrder(order as 'asc' | 'desc')
          }}
          className="mb-6"
        />

        {/* Posts Table */}
        {(loading || campaignsLoading || sortedRows.length > 0) ? (
          <Card className="border-gray-200 bg-white shadow-sm overflow-hidden">
            <CardContent className="p-0">
              <Table>
                  <TableHeader>
                    <TableRow className="border-b border-gray-200 bg-gradient-to-r from-gray-50 to-gray-50/80">
                      <TableHead 
                        className="w-[60px] pl-2 pr-2 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                        onClick={() => handleHeaderClick('status')}
                      >
                        <div className="flex items-center justify-center gap-2">
                          <span>Status</span>
                          {getSortIcon('status')}
                        </div>
                      </TableHead>
                      <TableHead 
                        className="w-[150px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                        onClick={() => handleHeaderClick('platform')}
                      >
                        <div className="flex items-center gap-2">
                          <span>Platform/Account</span>
                          {getSortIcon('platform')}
                        </div>
                      </TableHead>
                      <TableHead 
                        className="w-[180px] px-5 py-3 cursor-pointer hover:bg-gray-100/70 transition-all duration-200 select-none font-semibold text-gray-700 text-xs uppercase tracking-wider"
                        onClick={() => handleHeaderClick('date')}
                      >
                        <div className="flex items-center gap-2">
                          <span>Date</span>
                          {getSortIcon('date')}
                        </div>
                      </TableHead>
                      <TableHead className="w-[250px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Content</TableHead>
                      <TableHead className="w-[120px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Media</TableHead>
                      <TableHead className="w-[150px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider">Campaign</TableHead>
                      <TableHead className="w-[200px] px-5 py-3 font-semibold text-gray-700 text-xs uppercase tracking-wider text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(loading || campaignsLoading) ? (
                      // Skeleton loading rows
                      Array.from({ length: 5 }).map((_, idx) => (
                        <TableRow key={`skeleton-${idx}`} className="border-b border-gray-100">
                          <TableCell className="pl-2 pr-2 py-2.5">
                            <div className="flex items-center justify-center">
                              <Skeleton className="h-8 w-8 rounded-full" />
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="flex items-center gap-3">
                              <Skeleton className="h-8 w-8 rounded-lg" />
                              <div className="flex flex-col gap-1.5">
                                <Skeleton className="h-4 w-20" />
                                <Skeleton className="h-3 w-16" />
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <Skeleton className="h-4 w-32" />
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <Skeleton className="h-4 w-48" />
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="flex items-center gap-2">
                              <Skeleton className="h-10 w-10 rounded" />
                              <Skeleton className="h-10 w-10 rounded" />
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <Skeleton className="h-6 w-24 rounded-full" />
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <Skeleton className="h-8 w-8 rounded-md" />
                              <Skeleton className="h-8 w-8 rounded-md" />
                              <Skeleton className="h-8 w-8 rounded-md" />
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    ) : (
                      paginatedRows.map((row) => {
                      const { post, platform, account } = row
                      const campaign = workspaceCampaigns.find(c => c.id === post.campaignId)
                      const logoPath = getPlatformLogo(platform)
                      const displayName = getPlatformDisplayName(platform)
                      
                      // Check if this post has multiple platforms/accounts
                      const platformCount = postPlatformCounts.get(post.id) || 1
                      const hasMultiplePlatforms = platformCount > 1
                      
                      // Build className - only add colored left border for posts with multiple platforms
                      let rowClassName = 'border-b border-gray-100 hover:bg-gradient-to-r hover:from-blue-50/30 hover:to-purple-50/20 transition-all duration-200 group'
                      
                      if (hasMultiplePlatforms) {
                        const postColor = postColorMap.get(post.id) || 'border-l-gray-400'
                        rowClassName += ` border-l-4 ${postColor}`
                      }
                      
                      return (
                        <TableRow 
                          key={`${post.id}-${platform}-${account?.id || 'no-account'}`}
                          className={rowClassName}
                        >
                          <TableCell className="pl-2 pr-2 py-2.5">
                            <div className="flex items-center justify-center">
                              {getStatusIcon(row)}
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="flex items-center gap-3">
                              {logoPath && (
                                <div className="flex-shrink-0 w-8 h-8 rounded-lg bg-gray-50 flex items-center justify-center border border-gray-200 group-hover:border-gray-300 transition-colors">
                                  <Image
                                    src={logoPath}
                                    alt={displayName}
                                    width={18}
                                    height={18}
                                    className="object-contain"
                                  />
                                </div>
                              )}
                              <div className="flex flex-col min-w-0">
                                <span className="text-sm font-semibold text-gray-900 truncate">{displayName}</span>
                                {account && (
                                  <span className="text-xs text-gray-500 truncate">{account.accountName}</span>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="text-sm text-gray-700 font-medium">
                              {getDateDisplay(post)}
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            <div className="text-sm text-gray-700 line-clamp-2 max-w-[250px]">
                              {post.content.text || (
                                <span className="text-gray-400 italic">No content</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            {post.content.mediaUrls && post.content.mediaUrls.length > 0 ? (
                              <div className="flex items-center gap-2">
                                <div className="flex -space-x-2">
                                  {post.content.mediaUrls.slice(0, 3).map((url, idx) => {
                                    const isVideo = isVideoUrl(url)
                                    return (
                                      <div
                                        key={idx}
                                        className="w-10 h-10 rounded border-2 border-white bg-gray-100 overflow-hidden relative group"
                                      >
                                        {isVideo ? (
                                          <>
                                            <video
                                              src={url}
                                              className="w-full h-full object-cover"
                                              preload="metadata"
                                              muted
                                              playsInline
                                              onError={(e) => {
                                                const target = e.target as HTMLVideoElement
                                                target.style.display = 'none'
                                              }}
                                            />
                                            <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                              <div className="w-4 h-4 bg-white/90 rounded-full flex items-center justify-center">
                                                <Play className="h-2.5 w-2.5 text-gray-900 ml-0.5" fill="currentColor" />
                                              </div>
                                            </div>
                                          </>
                                        ) : (
                                          <Image
                                            src={url}
                                            alt={`Media ${idx + 1}`}
                                            width={40}
                                            height={40}
                                            className="w-full h-full object-cover"
                                            onError={(e) => {
                                              const target = e.target as HTMLImageElement
                                              target.style.display = 'none'
                                            }}
                                          />
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                                {post.content.mediaUrls.length > 3 && (
                                  <span className="text-xs text-gray-500 font-medium">
                                    +{post.content.mediaUrls.length - 3}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-sm text-gray-400">—</span>
                            )}
                          </TableCell>
                          <TableCell className="px-5 py-2.5">
                            {campaign ? (
                              <Badge variant="outline" className="text-xs px-2.5 py-1 bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100/70 transition-colors font-medium">
                                {campaign.name}
                              </Badge>
                            ) : (
                              <span className="text-sm text-gray-400">—</span>
                            )}
                          </TableCell>
                          <TableCell className="px-5 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Post Preview */}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-blue-50 hover:text-blue-600 rounded-md"
                                onClick={(e) => handlePreviewClick(row, e)}
                                title="Preview Post"
                              >
                                <Eye className="h-4 w-4" />
                              </Button>

                              {/* Full Post View */}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-100 hover:text-gray-700 rounded-md"
                                onClick={(e) => handleViewPost(post, e)}
                                title="View Full Post"
                              >
                                <FileText className="h-4 w-4" />
                              </Button>

                              {/* Live Post URL */}
                              {getPublishedUrl(row) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-green-50 hover:text-green-600 rounded-md"
                                  onClick={(e) => handleLiveUrlClick(row, e)}
                                  title="View Live Post"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </Button>
                              )}

                              {/* Edit Post */}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-purple-50 hover:text-purple-600 rounded-md"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleEditPost(post)
                                }}
                                title="Edit Post"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>

                              {/* Delete Post */}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-50 hover:text-red-600 rounded-md"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleDeletePost(post)
                                }}
                                title="Delete Post"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                      })
                    )}
                  </TableBody>
                </Table>
            </CardContent>
          </Card>
        ) : (
          <EmptyState
            icon={FileText}
            title={
              searchQuery || statusFilter.length > 0 || platformFilter.length > 0 || campaignFilter.length > 0
                ? 'No posts match your filters'
                : 'No posts yet'
            }
            description={
              searchQuery || statusFilter.length > 0 || platformFilter.length > 0 || campaignFilter.length > 0
                ? 'Try adjusting your filters or search terms to find what you\'re looking for'
                : 'Create your first post to get started with scheduling and publishing content'
            }
            action={
              !searchQuery && statusFilter.length === 0 && platformFilter.length === 0 && campaignFilter.length === 0
                ? {
                    label: 'Create First Post',
                    onClick: () => router.push(`/workspace/${workspaceId}/compose`),
                  }
                : undefined
            }
          />
        )}

        {/* Pagination */}
        {!loading && !campaignsLoading && sortedRows.length > 0 && (
          <div className="mt-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="text-sm text-gray-700 font-medium whitespace-nowrap">
                Showing <span className="text-palette-navy font-semibold">{startIndex + 1}</span> to <span className="text-palette-navy font-semibold">{Math.min(endIndex, sortedRows.length)}</span> of <span className="text-palette-navy font-semibold">{sortedRows.length}</span> {sortedRows.length === 1 ? 'post' : 'posts'}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-600 whitespace-nowrap">Rows per page:</span>
                <Select value={rowsPerPage.toString()} onValueChange={(value) => setRowsPerPage(Number(value))}>
                  <SelectTrigger className="w-20 h-8 text-sm border-gray-300 hover:border-gray-400 transition-colors">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                    <SelectItem value="200">200</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center">
                <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      href="#"
                      onClick={(e) => {
                        e.preventDefault()
                        if (currentPage > 1) setCurrentPage(currentPage - 1)
                      }}
                      className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                  
                  {(() => {
                    const pages: (number | 'ellipsis')[] = []
                    
                    // Always show first page
                    pages.push(1)
                    
                    // Add ellipsis if there's a gap after page 1
                    if (currentPage > 3) {
                      pages.push('ellipsis')
                    }
                    
                    // Add pages around current page
                    for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                      if (i !== 1 && i !== totalPages) {
                        pages.push(i)
                      }
                    }
                    
                    // Add ellipsis if there's a gap before last page
                    if (currentPage < totalPages - 2) {
                      pages.push('ellipsis')
                    }
                    
                    // Always show last page (if more than 1 page)
                    if (totalPages > 1) {
                      pages.push(totalPages)
                    }
                    
                    // Remove duplicates
                    const uniquePages: (number | 'ellipsis')[] = []
                    let lastWasEllipsis = false
                    pages.forEach((page) => {
                      if (page === 'ellipsis') {
                        if (!lastWasEllipsis) {
                          uniquePages.push('ellipsis')
                          lastWasEllipsis = true
                        }
                      } else {
                        if (!uniquePages.includes(page)) {
                          uniquePages.push(page)
                          lastWasEllipsis = false
                        }
                      }
                    })
                    
                    return uniquePages.map((page, idx) => {
                      if (page === 'ellipsis') {
                        return (
                          <PaginationItem key={`ellipsis-${idx}`}>
                            <PaginationEllipsis />
                          </PaginationItem>
                        )
                      }
                      return (
                        <PaginationItem key={page}>
                          <PaginationLink
                            href="#"
                            onClick={(e) => {
                              e.preventDefault()
                              setCurrentPage(page)
                            }}
                            isActive={currentPage === page}
                            className={cn(
                              "cursor-pointer",
                              currentPage === page 
                                ? "bg-palette-gold text-palette-navy border-0 shadow-sm hover:bg-palette-gold/90 font-semibold" 
                                : "hover:bg-gray-100"
                            )}
                          >
                            {page}
                          </PaginationLink>
                        </PaginationItem>
                      )
                    })
                  })()}
                  
                  <PaginationItem>
                    <PaginationNext
                      href="#"
                      onClick={(e) => {
                        e.preventDefault()
                        if (currentPage < totalPages) setCurrentPage(currentPage + 1)
                      }}
                      className={currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                    />
                  </PaginationItem>
                </PaginationContent>
                </Pagination>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Preview Dialog */}
      {mobilePreviewPost && (
        <MobilePreviewDialog
          post={mobilePreviewPost}
          platform={mobilePreviewPlatform}
          account={mobilePreviewAccount}
          open={!!mobilePreviewPost}
          onOpenChange={(open) => {
            if (!open) {
              setMobilePreviewPost(null)
              setMobilePreviewPlatform(null)
              setMobilePreviewAccount(null)
            }
          }}
        />
      )}

      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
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
    </div>
  )
}
