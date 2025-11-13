'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useIsMobile } from '@/hooks/use-mobile'
import { 
  FileText,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { PostsTable } from '@/components/posts/posts-table'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { CorporateButton } from '@/components/ui/corporate-button'
import { PageHeader } from '@/components/ui/page-header'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { FiltersSearch } from '@/components/ui/filters-search'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog'

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const isMobile = useIsMobile()
  
  // State management
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [selectedPosts, setSelectedPosts] = React.useState<Set<string>>(new Set())
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'campaign'>('date')
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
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

  const toggleGroup = (group: 'scheduled' | 'published' | 'draft' | 'failed') => {
    setCollapsedGroups(prev => ({
      ...prev,
      [group]: !prev[group]
    }))
  }


  // Reset local state when workspace changes
  React.useEffect(() => {
    setSearchQuery('')
    setStatusFilter([])
    setPlatformFilter([])
    setCampaignFilter([])
    setSelectedPosts(new Set())
    setSelectedPost(null)
  }, [workspaceId])

  // Get workspace-specific data first
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Filter and search posts
  const getFilteredPosts = () => {
    const filtered = workspacePosts.filter(post => {
      // Search filter
      if (searchQuery && !post.content.text.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false
      }

      // Status filter
      if (statusFilter.length > 0) {
        const now = new Date()
        let matchesStatus = false
        for (const status of statusFilter) {
          if (status === 'scheduled' && post.status === 'scheduled' && post.scheduledFor > now) {
            matchesStatus = true
            break
          } else if (status === 'draft' && post.status === 'draft') {
            matchesStatus = true
            break
          } else if (status === 'published' && (post.status === 'published' || (post.scheduledFor <= now && post.status === 'scheduled'))) {
            matchesStatus = true
            break
          } else if (status === 'failed' && post.status === 'failed') {
            matchesStatus = true
            break
          }
        }
        if (!matchesStatus) return false
      }

      // Platform filter
      if (platformFilter.length > 0) {
        const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest', 'discord']
        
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
        const matchesPlatform = platformFilter.some(platform => postPlatforms.has(platform))
        if (!matchesPlatform) return false
      }

      // Campaign filter
      if (campaignFilter.length > 0 && post.campaignId && !campaignFilter.includes(post.campaignId)) {
        return false
      }

      return true
    })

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
        case 'campaign':
          const campaignA = campaigns.find(c => c.id === a.campaignId)?.name || ''
          const campaignB = campaigns.find(c => c.id === b.campaignId)?.name || ''
          comparison = campaignA.localeCompare(campaignB)
          break
      }

      return sortOrder === 'asc' ? comparison : -comparison
    })
  }

  const filteredPosts = getFilteredPosts()

  // Group posts by status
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

  const handleSelectPost = (postId: string, checked: boolean) => {
    const newSelected = new Set(selectedPosts)
    if (checked) {
      newSelected.add(postId)
    } else {
      newSelected.delete(postId)
    }
    setSelectedPosts(newSelected)
  }

  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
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
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                  <FileText className="h-6 w-6 text-palette-navy" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.length}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.filter(post => post.status === 'draft').length}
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
                    {workspacePosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}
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
                    {workspacePosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}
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
                    {workspacePosts.filter(post => post.status === 'failed').length}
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
              { value: 'discord', label: 'Discord' },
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
            { value: 'campaign-asc', label: 'Campaign (A-Z)' },
            { value: 'campaign-desc', label: 'Campaign (Z-A)' },
          ]}
          sortValue={`${sortBy}-${sortOrder}`}
          onSortChange={(value) => {
            const [field, order] = value.split('-')
            setSortBy(field as 'date' | 'status' | 'campaign')
            setSortOrder(order as 'asc' | 'desc')
          }}
          className="mb-6"
        />


        {/* Posts List - Grouped by Status */}
        {filteredPosts.length > 0 ? (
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
                    campaigns={workspaceCampaigns}
                    socialAccounts={socialAccounts}
                    selectedPosts={selectedPosts}
                    onSelectPost={handleSelectPost}
                    onSelectAll={undefined}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                    showCheckboxes={true}
                    showActions={true}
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
                    campaigns={workspaceCampaigns}
                    socialAccounts={socialAccounts}
                    selectedPosts={selectedPosts}
                    onSelectPost={handleSelectPost}
                    onSelectAll={undefined}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                    showCheckboxes={true}
                    showActions={true}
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
                    campaigns={workspaceCampaigns}
                    socialAccounts={socialAccounts}
                    selectedPosts={selectedPosts}
                    onSelectPost={handleSelectPost}
                    onSelectAll={undefined}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                    showCheckboxes={true}
                    showActions={true}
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
                    campaigns={workspaceCampaigns}
                    socialAccounts={socialAccounts}
                    selectedPosts={selectedPosts}
                    onSelectPost={handleSelectPost}
                    onSelectAll={undefined}
                    onPostClick={handlePostClick}
                    onEditPost={handleEditPost}
                    onDeletePost={handleDeletePost}
                    showCheckboxes={true}
                    showActions={true}
                  />
                )}
              </div>
            )}
          </div>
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
      </div>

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
