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
  Info,
  Plus
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { PostPreviewDialog } from '@/components/posts/previews/post-preview-dialog'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { CorporateButton } from '@/components/ui/corporate-button'
import { PageHeader } from '@/components/ui/page-header'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { toast } from 'sonner'
import { FiltersSearch } from '@/components/ui/filters-search'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { PublicationsTable } from '@/components/posts/tables/publications-table'
import { PostsTableView } from '@/components/posts/tables/posts-table-view'
import { 
  PostPlatformRow,
  getPostPlatformAccounts,
  getPlatformStatus,
  getPostOverallStatus
} from '@/components/posts/shared/table-utils'

type PostRowWithPlatforms = PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace, loading, campaignsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  
  // State management
  const [viewMode, setViewMode] = React.useState<'publications' | 'posts'>('posts')
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusTab, setStatusTab] = React.useState<'drafts' | 'scheduled' | 'published' | 'failed'>('published')
  const [statusFilter, setStatusFilter] = React.useState<string[]>(['published'])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPost, setMobilePreviewPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPlatform, setMobilePreviewPlatform] = React.useState<string | null>(null)
  const [mobilePreviewAccount, setMobilePreviewAccount] = React.useState<SocialAccount | null>(null)
  const [mobilePreviewPlatformAccounts, setMobilePreviewPlatformAccounts] = React.useState<Array<{ platform: string; account: SocialAccount | null }> | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'platform' | 'created'>('date')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')
  const [currentPage, setCurrentPage] = React.useState(1)
  const [rowsPerPage, setRowsPerPage] = React.useState(25)

  // Reset local state when workspace changes
  React.useEffect(() => {
    setSearchQuery('')
    setStatusTab('published')
    setStatusFilter(['published'])
    setPlatformFilter([])
    setCampaignFilter([])
    setSelectedPost(null)
  }, [workspaceId])

  // Update statusFilter when statusTab changes
  React.useEffect(() => {
    // Map tab value to status filter value
    const statusMap: Record<string, string> = {
      'drafts': 'draft',
      'scheduled': 'scheduled',
      'published': 'published',
      'failed': 'failed'
    }
    setStatusFilter([statusMap[statusTab]])
  }, [statusTab])

  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Expand posts into rows (one per platform/account) - for publications view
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

  // Content pieces rows (one per post) - for posts view
  const contentPiecesRows = React.useMemo(() => {
    return workspacePosts.map(post => {
      const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
      // Pass platformAccounts to ensure we check ALL target accounts, including multiple accounts of the same platform
      const overallStatus = getPostOverallStatus(post, socialAccounts, platformAccounts)
      
      return {
        post,
        platform: 'multiple', // Indicates multiple platforms
        account: null, // No single account for content pieces
        platformStatus: overallStatus,
        platformAccounts // Store all platforms for display
      } as PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }
    })
  }, [workspacePosts, socialAccounts])

  // Select rows based on view mode
  const allRows = React.useMemo(() => {
    return viewMode === 'publications' ? expandedRows : contentPiecesRows
  }, [viewMode, expandedRows, contentPiecesRows])

  // Calculate stats based on view mode
  const stats = React.useMemo(() => {
    if (viewMode === 'publications') {
      // Platform-specific counts
      return {
        total: expandedRows.length,
        drafts: expandedRows.filter(row => row.platformStatus === 'draft').length,
        scheduled: expandedRows.filter(row => row.platformStatus === 'scheduled').length,
        published: expandedRows.filter(row => row.platformStatus === 'success').length,
        failed: expandedRows.filter(row => row.platformStatus === 'failed').length,
      }
    } else {
      // Content pieces counts
      return {
        total: contentPiecesRows.length,
        drafts: contentPiecesRows.filter(row => row.platformStatus === 'draft').length,
        scheduled: contentPiecesRows.filter(row => row.platformStatus === 'scheduled').length,
        published: contentPiecesRows.filter(row => row.platformStatus === 'success').length,
        failed: contentPiecesRows.filter(row => row.platformStatus === 'failed').length,
      }
    }
  }, [viewMode, expandedRows, contentPiecesRows])

  // Filter rows
  const filteredRows = React.useMemo(() => {
    return allRows.filter(row => {
      const { post, platform, platformStatus } = row
      
      // Search filter
      if (searchQuery && !post.content.text.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false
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

      // Platform filter - for publications view, check platform; for posts view, check if post has any matching platform
      if (platformFilter.length > 0) {
        if (viewMode === 'publications') {
          if (!platformFilter.includes(platform)) {
            return false
          }
        } else {
          // For posts view, check if post has any of the filtered platforms
          const postRow = row as PostRowWithPlatforms
          const postPlatforms = postRow.platformAccounts || []
          const hasMatchingPlatform = postPlatforms.some((pa: { platform: string }) => 
            platformFilter.includes(pa.platform)
          )
          if (!hasMatchingPlatform) return false
        }
      }

      // Campaign filter
      if (campaignFilter.length > 0 && (!post.campaignId || !campaignFilter.includes(post.campaignId))) {
        return false
      }

      return true
    })
  }, [allRows, searchQuery, statusFilter, platformFilter, campaignFilter, viewMode])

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
          if (viewMode === 'publications') {
            comparison = a.platform.localeCompare(b.platform)
          } else {
            // For posts view, compare by number of platforms
            const rowA = a as PostRowWithPlatforms
            const rowB = b as PostRowWithPlatforms
            const platformsA = rowA.platformAccounts?.length || 0
            const platformsB = rowB.platformAccounts?.length || 0
            comparison = platformsA - platformsB
          }
          break
      }
      
      const result = sortOrder === 'asc' ? comparison : -comparison
      
      // For publications view, if same post, sort by platform/account
      if (viewMode === 'publications' && a.post.id === b.post.id && result === 0) {
        const platformComparison = a.platform.localeCompare(b.platform)
        if (platformComparison !== 0) {
          return platformComparison
        }
        const accountA = a.account?.accountName || ''
        const accountB = b.account?.accountName || ''
        return accountA.localeCompare(accountB)
      }
      
      return result
    })
  }, [filteredRows, sortBy, sortOrder, viewMode])

  // Count how many platforms/accounts each post has and assign colors (only for publications view)
  const { postPlatformCounts, postColorMap } = React.useMemo(() => {
    if (viewMode === 'posts') {
      return { postPlatformCounts: new Map(), postColorMap: new Map() }
    }
    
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
  }, [sortedRows, viewMode])

  // Pagination calculations
  const totalPages = Math.ceil(sortedRows.length / rowsPerPage)
  const startIndex = (currentPage - 1) * rowsPerPage
  const endIndex = startIndex + rowsPerPage
  const paginatedRows = sortedRows.slice(startIndex, endIndex)

  // Reset to page 1 when filters change or rows per page changes
  React.useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, statusFilter, platformFilter, campaignFilter, sortBy, sortOrder, rowsPerPage])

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

  const handleViewPost = (post: ScheduledPost, e: React.MouseEvent) => {
    e.stopPropagation()
    router.push(`/workspace/${workspaceId}/posts/${post.id}`)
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
      const response = await fetch('/api/app/posts/delete', {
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

  const handleSortChange = (column: 'date' | 'status' | 'platform' | 'created') => {
    if (sortBy === column) {
      // Toggle sort order if clicking the same column
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      // Set new column and default to ascending
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-[#f5f6f8]">
      <div className="max-w-[1600px] mx-auto py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title={viewMode === 'publications' ? 'Publications' : 'Posts'}
          subtitle={
            viewMode === 'publications' 
              ? `Manage all platform publications across ${currentWorkspace.name}`
              : `Manage all content pieces across ${currentWorkspace.name}`
          }
          icon={FileText}
          action={
            <CorporateButton 
              onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
            >
              <Plus className="h-4 w-4 mr-2" />
              Create Post
            </CorporateButton>
          }
        />

        {/* View Mode Toggle */}
        <div className="mb-6 flex items-center justify-between">
          <Tabs value={viewMode} onValueChange={(value) => setViewMode(value as 'publications' | 'posts')} className="w-auto">
            <TabsList className="bg-white border border-gray-300">
              <TabsTrigger value="posts" className="data-[state=active]:bg-palette-navy data-[state=active]:text-white">
                Posts
              </TabsTrigger>
              <TabsTrigger value="publications" className="data-[state=active]:bg-palette-navy data-[state=active]:text-white">
                Publications
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-4 w-4 text-gray-400 hover:text-gray-600 cursor-help" />
              </TooltipTrigger>
              <TooltipContent className="bg-gray-800 text-white max-w-xs">
                <p>
                  {viewMode === 'publications' 
                    ? 'Publications: Shows each platform publication separately. One post published to 3 platforms = 3 rows.'
                    : 'Posts: Shows unique content pieces. One post published to 3 platforms = 1 row with platform badges.'}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>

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
                  <p className="text-sm text-gray-500">
                    {viewMode === 'publications' ? 'Draft Publications' : 'Draft Posts'}
                  </p>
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
                  <p className="text-sm text-gray-500">
                    {viewMode === 'publications' ? 'Scheduled Publications' : 'Scheduled Posts'}
                  </p>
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
                  <p className="text-sm text-gray-500">
                    {viewMode === 'publications' ? 'Failed Publications' : 'Failed Posts'}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters and Search */}
        <FiltersSearch
          searchPlaceholder="Search publications by content..."
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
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

        {/* Status Tabs */}
        <div className="mb-6">
          <Tabs value={statusTab} onValueChange={(value) => setStatusTab(value as 'drafts' | 'scheduled' | 'published' | 'failed')}>
            <TabsList className="bg-white border border-gray-300 w-full md:w-auto">
              <TabsTrigger 
                value="drafts" 
                className="data-[state=active]:bg-palette-navy data-[state=active]:text-white"
              >
                Drafts ({stats.drafts})
              </TabsTrigger>
              <TabsTrigger 
                value="scheduled" 
                className="data-[state=active]:bg-palette-navy data-[state=active]:text-white"
              >
                Scheduled ({stats.scheduled})
              </TabsTrigger>
              <TabsTrigger 
                value="published" 
                className="data-[state=active]:bg-palette-navy data-[state=active]:text-white"
              >
                Published ({stats.published})
              </TabsTrigger>
              <TabsTrigger 
                value="failed" 
                className="data-[state=active]:bg-palette-navy data-[state=active]:text-white"
              >
                Failed ({stats.failed})
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Table */}
        {(loading || campaignsLoading || sortedRows.length > 0) ? (
          viewMode === 'publications' ? (
            <PublicationsTable
              rows={paginatedRows as PostPlatformRow[]}
              campaigns={workspaceCampaigns}
              socialAccounts={socialAccounts}
              loading={loading || campaignsLoading}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortChange={handleSortChange}
              onPreviewClick={handlePreviewClick}
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
              postPlatformCounts={postPlatformCounts}
              postColorMap={postColorMap}
            />
          ) : (
            <PostsTableView
              rows={paginatedRows as (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[]}
              campaigns={workspaceCampaigns}
              loading={loading || campaignsLoading}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortChange={handleSortChange}
              onPreviewClick={handlePreviewClick}
              onViewPost={handleViewPost}
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
            />
          )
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
                                ? "bg-palette-navy text-white border-0 shadow-sm hover:bg-palette-navy/90 font-semibold" 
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
