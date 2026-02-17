'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import {
  FileText,
  Plus,
  CheckSquare,
  Pencil,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { CorporateButton } from '@/components/ui/corporate-button'
import { PageHeader } from '@/components/ui/page-header'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { toast } from 'sonner'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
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
import { PostsTableView } from '@/components/posts/tables/posts-table-view'
import { 
  PostPlatformRow,
  getPostPlatformAccounts,
  getPostOverallStatus
} from '@/components/posts/shared/table-utils'

type PostRowWithPlatforms = PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> }

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('posts')
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace, loading, campaignsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  
  // State management
  const [statusTab, setStatusTab] = React.useState<'draft' | 'scheduled' | 'published' | 'failed' | 'all'>('all')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])

  // Update statusFilter when statusTab changes
  React.useEffect(() => {
    if (statusTab === 'all') {
      setStatusFilter([])
    } else {
      setStatusFilter([statusTab])
    }
  }, [statusTab])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [selectedPostForDetails, setSelectedPostForDetails] = React.useState<ScheduledPost | null>(null)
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
  const [isRefreshing, setIsRefreshing] = React.useState(false)
  const [selectionMode, setSelectionMode] = React.useState(false)
  const [selectedPostIds, setSelectedPostIds] = React.useState<Set<string>>(new Set())

  const handleTogglePost = React.useCallback((postId: string) => {
    setSelectedPostIds(prev => {
      const next = new Set(prev)
      if (next.has(postId)) {
        next.delete(postId)
      } else {
        next.add(postId)
      }
      return next
    })
  }, [])

  const handleToggleAll = React.useCallback((postIds: string[]) => {
    setSelectedPostIds(prev => {
      const allSelected = postIds.every(id => prev.has(id))
      if (allSelected) {
        // Deselect all visible
        const next = new Set(prev)
        postIds.forEach(id => next.delete(id))
        return next
      } else {
        // Select all visible
        const next = new Set(prev)
        postIds.forEach(id => next.add(id))
        return next
      }
    })
  }, [])

  const handleExitSelectionMode = React.useCallback(() => {
    setSelectionMode(false)
    setSelectedPostIds(new Set())
  }, [])

  const EDIT_SESSION_KEY = `edit-session-${workspaceId}`

  const handleEditSelected = React.useCallback(() => {
    if (selectedPostIds.size === 0) return
    const ids = Array.from(selectedPostIds)
    localStorage.setItem(EDIT_SESSION_KEY, JSON.stringify({
      ids,
      timestamp: Date.now()
    }))
    router.push(`/workspace/${workspaceId}/posts/edit?ids=${ids.join(',')}`)
  }, [selectedPostIds, router, workspaceId, EDIT_SESSION_KEY])

  // Reset local state when workspace changes
  React.useEffect(() => {
    setStatusTab('all')
    setStatusFilter([])
    setPlatformFilter([])
    setCampaignFilter([])
  }, [workspaceId])

  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Edit session resume banner
  const [editSession, setEditSession] = React.useState<{ ids: string[], timestamp: number } | null>(null)

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem(EDIT_SESSION_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Date.now() - parsed.timestamp < 24 * 60 * 60 * 1000) {
          const existingIds = parsed.ids.filter((id: string) =>
            workspacePosts.some(p => p.id === id)
          )
          if (existingIds.length > 0) {
            setEditSession({ ids: existingIds, timestamp: parsed.timestamp })
          } else {
            localStorage.removeItem(EDIT_SESSION_KEY)
            setEditSession(null)
          }
        } else {
          localStorage.removeItem(EDIT_SESSION_KEY)
          setEditSession(null)
        }
      }
    } catch { /* ignore */ }
  }, [workspacePosts, EDIT_SESSION_KEY])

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

  // Always use posts view (content pieces)
  const allRows = React.useMemo(() => {
    return contentPiecesRows
  }, [contentPiecesRows])

  // Calculate stats for posts view
  const stats = React.useMemo(() => {
    // Content pieces counts
    return {
      total: contentPiecesRows.length,
      drafts: contentPiecesRows.filter(row => row.platformStatus === 'draft').length,
      scheduled: contentPiecesRows.filter(row => row.platformStatus === 'scheduled').length,
      published: contentPiecesRows.filter(row => row.platformStatus === 'success').length,
      failed: contentPiecesRows.filter(row => row.platformStatus === 'failed').length,
    }
  }, [contentPiecesRows])

  // Filter rows
  const filteredRows = React.useMemo(() => {
    return allRows.filter(row => {
      const { post, platformStatus } = row
      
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
        // For posts view, check if post has any of the filtered platforms
        const postRow = row as PostRowWithPlatforms
        const postPlatforms = postRow.platformAccounts || []
        const hasMatchingPlatform = postPlatforms.some((pa: { platform: string }) => 
          platformFilter.includes(pa.platform)
        )
        if (!hasMatchingPlatform) return false
      }

      // Campaign filter
      if (campaignFilter.length > 0 && (!post.campaignId || !campaignFilter.includes(post.campaignId))) {
        return false
      }

      return true
    })
  }, [allRows, statusFilter, platformFilter, campaignFilter])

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
          const rowA = a as PostRowWithPlatforms
          const rowB = b as PostRowWithPlatforms
          const platformsA = rowA.platformAccounts?.length || 0
          const platformsB = rowB.platformAccounts?.length || 0
          comparison = platformsA - platformsB
          break
      }
      
      const result = sortOrder === 'asc' ? comparison : -comparison
      
      return result
    })
  }, [filteredRows, sortBy, sortOrder])


  // Pagination calculations
  const totalPages = Math.ceil(sortedRows.length / rowsPerPage)
  const startIndex = (currentPage - 1) * rowsPerPage
  const endIndex = startIndex + rowsPerPage
  const paginatedRows = sortedRows.slice(startIndex, endIndex)

  // Reset to page 1 when filters change or rows per page changes
  React.useEffect(() => {
    setCurrentPage(1)
  }, [statusFilter, platformFilter, campaignFilter, sortBy, sortOrder, rowsPerPage])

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

  const handleEditInEditor = React.useCallback((post: ScheduledPost) => {
    localStorage.setItem(EDIT_SESSION_KEY, JSON.stringify({
      ids: [post.id],
      timestamp: Date.now()
    }))
    router.push(`/workspace/${workspaceId}/posts/edit?ids=${post.id}`)
  }, [router, workspaceId, EDIT_SESSION_KEY])

  const handleReusePost = (post: ScheduledPost) => {
    // Navigate to compose page with post ID and reuse flag to duplicate the post
    router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
  }

  const handleRowClick = (post: ScheduledPost) => {
    setSelectedPostForDetails(post)
  }

  const handleDeletePost = (post: ScheduledPost) => {
    setPostToDelete(post)
    setShowDeleteConfirmation(true)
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
        toast.success(t('delete.success'))
        setPostToDelete(null)
      } else {
        toast.error(t('delete.error'))
      }
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(t('delete.error'))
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

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshPosts()
    } catch (error) {
      console.error('Error refreshing posts:', error)
    } finally {
      setIsRefreshing(false)
    }
  }

  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
      <div className="max-w-[1600px] mx-auto py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle', { workspace: currentWorkspace.name })}
          icon={FileText}
          action={
            <div className="flex items-center gap-2">
              {selectionMode ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExitSelectionMode}
                  className="border-gray-200 dark:border-palette-cream/20 text-palette-dark dark:text-palette-cream"
                >
                  <X className="h-4 w-4 mr-1.5" />
                  {t('selection.cancel')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectionMode(true)}
                  className="border-gray-200 dark:border-palette-cream/20 text-palette-dark dark:text-palette-cream"
                >
                  <CheckSquare className="h-4 w-4 mr-1.5" />
                  {t('selection.select')}
                </Button>
              )}
              <CorporateButton
                onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
              >
                <Plus className="h-4 w-4 mr-2" />
                {t('createPost')}
              </CorporateButton>
            </div>
          }
        />

        {/* Resume editing banner */}
        {editSession && (
          <div className="mb-4 flex items-center justify-between px-4 py-3 bg-palette-orange/10 border border-palette-orange/20 rounded-lg">
            <span className="text-sm text-palette-dark dark:text-palette-cream">
              {t('editSession.resumeBanner', { count: editSession.ids.length })}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => {
                localStorage.removeItem(EDIT_SESSION_KEY)
                setEditSession(null)
              }}>
                {t('editSession.dismiss')}
              </Button>
              <Button size="sm" className="bg-palette-orange hover:bg-palette-orange/90 text-white" onClick={() => {
                router.push(`/workspace/${workspaceId}/posts/edit?ids=${editSession.ids.join(',')}`)
              }}>
                {t('editSession.resume')}
              </Button>
            </div>
          </div>
        )}

        {/* Table */}
        {/* Always show table if filters are applied, even if no matches - this keeps headers visible */}
        {(loading || campaignsLoading || sortedRows.length > 0 || statusFilter.length > 0 || platformFilter.length > 0 || campaignFilter.length > 0) ? (
          <PostsTableView
            rows={paginatedRows as (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[]}
            campaigns={workspaceCampaigns}
            loading={loading || campaignsLoading}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortChange}
            onPreviewClick={handlePreviewClick}
            onEditPost={handleEditPost}
            onEditInEditor={handleEditInEditor}
            onDeletePost={handleDeletePost}
            onReusePost={handleReusePost}
            onRowClick={handleRowClick}
            platformFilter={platformFilter}
            campaignFilter={campaignFilter}
            statusFilter={statusFilter}
            statusTab={statusTab}
            stats={stats}
            onPlatformFilterChange={setPlatformFilter}
            onCampaignFilterChange={setCampaignFilter}
            onStatusTabChange={setStatusTab}
            onRefresh={handleRefresh}
            isRefreshing={isRefreshing}
            selectable={selectionMode}
            selectedPostIds={selectedPostIds}
            onTogglePost={handleTogglePost}
            onToggleAll={handleToggleAll}
          />
        ) : (
          <EmptyState
            icon={FileText}
            title={t('noPosts.title')}
            description={t('noPosts.description')}
            action={{
              label: t('createFirstPost'),
              onClick: () => router.push(`/workspace/${workspaceId}/compose`),
            }}
          />
        )}

        {/* Pagination */}
        {!loading && !campaignsLoading && sortedRows.length > 0 && (
          <div className="mt-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="text-sm text-palette-dark/70 dark:text-palette-cream/70 font-medium whitespace-nowrap">
                {t('pagination.showing', {
                  start: startIndex + 1,
                  end: Math.min(endIndex, sortedRows.length),
                  total: sortedRows.length,
                  post: sortedRows.length === 1 ? t('pagination.post') : t('pagination.posts')
                })}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-palette-dark/70 dark:text-palette-cream/70 whitespace-nowrap">{t('pagination.rowsPerPage')}</span>
                <Select value={rowsPerPage.toString()} onValueChange={(value) => setRowsPerPage(Number(value))}>
                  <SelectTrigger className="w-20 h-8 text-sm border-gray-200 dark:border-palette-cream/20 hover:border-gray-300 dark:hover:border-palette-cream/30 transition-colors bg-white dark:bg-palette-dark-lighter text-palette-dark dark:text-palette-cream">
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
                      className={cn(
                        currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer',
                        "text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-accent"
                      )}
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
                            <PaginationEllipsis className="text-palette-dark/70 dark:text-palette-cream/70" />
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
                                ? "bg-palette-dark text-white dark:bg-palette-orange dark:text-palette-cream border-0 shadow-sm hover:bg-palette-dark/90 font-semibold"
                                : "hover:bg-gray-100 dark:hover:bg-palette-dark-lighter text-palette-dark/70 dark:text-palette-cream/70"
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
                      className={cn(
                        currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer',
                        "text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-accent"
                      )}
                    />
                  </PaginationItem>
                </PaginationContent>
                </Pagination>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selection Mode Floating Bar */}
      {selectionMode && selectedPostIds.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-3 rounded-xl bg-palette-dark dark:bg-palette-dark-lighter border border-gray-700 dark:border-palette-cream/20 shadow-2xl">
          <span className="text-sm font-medium text-white dark:text-palette-cream whitespace-nowrap">
            {t('selection.selected', { count: selectedPostIds.size })}
          </span>
          <div className="w-px h-5 bg-gray-600 dark:bg-palette-cream/20" />
          <Button
            size="sm"
            onClick={handleEditSelected}
            className="bg-palette-orange hover:bg-palette-orange/90 text-white shadow-none"
          >
            <Pencil className="h-3.5 w-3.5 mr-1.5" />
            {t('selection.editSelected')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleExitSelectionMode}
            className="text-gray-300 hover:text-white hover:bg-gray-700 dark:text-palette-cream/70 dark:hover:text-palette-cream dark:hover:bg-palette-dark"
          >
            {t('selection.cancel')}
          </Button>
        </div>
      )}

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

      {/* Post Details Modal - Already exists below, removing duplicate */}

      {/* Post Details Modal */}
      {selectedPostForDetails && (
        <PostDetailsModal
          post={selectedPostForDetails}
          campaign={workspaceCampaigns.find(c => c.id === selectedPostForDetails.campaignId)}
          socialAccounts={socialAccounts}
          open={!!selectedPostForDetails}
          onOpenChange={(open) => !open && setSelectedPostForDetails(null)}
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
    </div>
  )
}
