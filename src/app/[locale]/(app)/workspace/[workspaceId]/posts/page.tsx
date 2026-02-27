'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import {
  FileText,
  Plus,
  Calendar,
  ImageIcon,
} from 'lucide-react'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CorporateButton } from '@/components/ui/corporate-button'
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
  
  const { scheduledPosts, refreshPosts, currentWorkspace, loading, postsLoading } = useWorkspace()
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
  const [selectedPostForDetails, setSelectedPostForDetails] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPost, setMobilePreviewPost] = React.useState<ScheduledPost | null>(null)
  const [mobilePreviewPlatform, setMobilePreviewPlatform] = React.useState<string | null>(null)
  const [mobilePreviewAccount, setMobilePreviewAccount] = React.useState<SocialAccount | null>(null)
  const [mobilePreviewPlatformAccounts, setMobilePreviewPlatformAccounts] = React.useState<Array<{ platform: string; account: SocialAccount | null }> | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'platform' | 'created'>('created')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')
  const [currentPage, setCurrentPage] = React.useState(1)
  const [rowsPerPage, setRowsPerPage] = React.useState(25)
  const [isRefreshing, setIsRefreshing] = React.useState(false)

  // Reset local state when workspace changes
  React.useEffect(() => {
    setStatusTab('all')
    setStatusFilter([])
    setPlatformFilter([])
  }, [workspaceId])

  // Get workspace-specific data
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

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
      const { platformStatus } = row
      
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

      return true
    })
  }, [allRows, statusFilter, platformFilter])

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
  }, [statusFilter, platformFilter, sortBy, sortOrder, rowsPerPage])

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
    <div data-tour="posts-page" className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
      <div className="max-w-[1600px] mx-auto py-6 md:py-8">
        {/* Header actions are integrated into the table header */}

        {/* Table */}
        {/* Always show table if filters are applied, even if no matches - this keeps headers visible */}
        {(loading || postsLoading || sortedRows.length > 0 || statusFilter.length > 0 || platformFilter.length > 0) ? (
          <PostsTableView
            rows={paginatedRows as (PostPlatformRow & { platformAccounts: Array<{ platform: string; account: SocialAccount | null }> })[]}
            loading={loading || postsLoading}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortChange}
            onPreviewClick={handlePreviewClick}
            onEditPost={handleEditPost}
            onDeletePost={handleDeletePost}
            onReusePost={handleReusePost}
            onRowClick={handleRowClick}
            platformFilter={platformFilter}
            statusFilter={statusFilter}
            statusTab={statusTab}
            stats={stats}
            onPlatformFilterChange={setPlatformFilter}
            onStatusTabChange={setStatusTab}
            onRefresh={handleRefresh}
            isRefreshing={isRefreshing}
            headerActions={
              <CorporateButton
                onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
              >
                <Plus className="h-4 w-4 mr-2" />
                {t('createPost')}
              </CorporateButton>
            }
          />
        ) : (
          <div className="px-4 md:px-6">
            <div className="bg-white dark:bg-palette-dark border-2 border-dashed border-palette-gold/30 dark:border-palette-gold/20 rounded-2xl p-8 md:p-12 relative overflow-hidden">
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-0 right-0 w-32 h-32 bg-palette-gold/5 rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-24 h-24 bg-palette-blue/5 rounded-full blur-2xl"></div>
              </div>

              <div className="relative z-10">
                <div className="flex justify-center mb-6">
                  <div className="relative">
                    <div className="absolute inset-0 bg-gradient-to-br from-palette-gold/20 to-palette-blue/20 rounded-full blur-xl animate-pulse"></div>
                    <div className="relative bg-gradient-to-br from-palette-gold/10 via-palette-blue/10 to-palette-gold/10 p-6 rounded-full border-2 border-palette-gold/30">
                      <FileText className="w-12 h-12 text-palette-navy/60 dark:text-palette-cream/60" />
                    </div>
                  </div>
                </div>

                <div className="text-center mb-8">
                  <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-2">
                    {t('noPosts.title')}
                  </h3>
                  <p className="text-gray-600 dark:text-palette-cream/70 text-sm max-w-md mx-auto">
                    {t('noPosts.description')}
                  </p>
                </div>

                {/* Ghost placeholder post rows */}
                <div className="flex flex-col gap-3 max-w-2xl mx-auto">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="opacity-30 bg-white dark:bg-palette-dark border-2 border-gray-200 dark:border-palette-cream/20 rounded-xl p-4 flex items-center gap-4"
                      style={{ animationDelay: `${i * 150}ms` }}
                    >
                      <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-gray-200 dark:from-palette-cream/20 to-gray-300 dark:to-palette-cream/10 flex items-center justify-center flex-shrink-0">
                        <ImageIcon className="w-5 h-5 text-gray-400 dark:text-palette-cream/50" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="h-3 bg-gray-200 dark:bg-palette-cream/20 rounded-full w-3/4"></div>
                        <div className="h-2 bg-gray-100 dark:bg-palette-cream/10 rounded-full w-1/2"></div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Calendar className="w-4 h-4 text-gray-400 dark:text-palette-cream/50" />
                        <div className="h-2 bg-gray-200 dark:bg-palette-cream/20 rounded-full w-16"></div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="text-center mt-8">
                  <CorporateButton
                    onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    {t('createFirstPost')}
                  </CorporateButton>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pagination */}
        {!loading && !postsLoading && sortedRows.length > 0 && (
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
