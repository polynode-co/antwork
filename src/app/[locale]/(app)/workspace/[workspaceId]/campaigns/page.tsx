"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Plus, Megaphone } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Campaign } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'
import { CampaignsTableView } from '@/components/campaigns/tables/campaigns-table-view'
import { ScheduledPost } from '@/types/database'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { getCampaignStatus } from '@/lib/campaign-status'
import { CreateCampaignModal } from '@/components/campaigns/create-campaign-modal'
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


export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshPosts } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('campaigns')
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = React.useState(false)

  // Auto-open modal if create query parameter is present
  React.useEffect(() => {
    if (searchParams.get('create') === 'true') {
      setIsCreateModalOpen(true)
      // Remove query parameter from URL
      router.replace(`/workspace/${workspaceId}/campaigns`, { scroll: false })
    }
  }, [searchParams, router, workspaceId])

  
  // Selected post for preview
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  
  // Filter state
  const [searchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [sortBy, setSortBy] = React.useState<'name' | 'date' | 'status' | 'created'>('created')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')
  const [statusTab, setStatusTab] = React.useState<'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'all'>('all')
  const [currentPage, setCurrentPage] = React.useState(1)
  const [rowsPerPage, setRowsPerPage] = React.useState(25)
  const [isRefreshing, setIsRefreshing] = React.useState(false)

  // Get all posts for a campaign
  const getCampaignPosts = React.useCallback((campaignId: string) => {
    return scheduledPosts
      .filter(post => post.campaignId === campaignId)
      .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
  }, [scheduledPosts])

  // Get unique platforms from campaign posts
  const getUniquePlatforms = (campaignId: string) => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'tiktok', 'pinterest']
    const campaignPosts = getCampaignPosts(campaignId)
    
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
  }

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)

  // Update statusFilter when statusTab changes
  React.useEffect(() => {
    if (statusTab === 'all') {
      setStatusFilter([])
    } else {
      setStatusFilter([statusTab])
    }
  }, [statusTab])

  // Filter campaigns
  const getFilteredCampaigns = () => {
    const filtered = workspaceCampaigns.filter(campaign => {
      // Search filter
      if (searchQuery && !campaign.name.toLowerCase().includes(searchQuery.toLowerCase()) && 
          !(campaign.description?.toLowerCase().includes(searchQuery.toLowerCase()))) {
        return false
      }
      
      // Status filter (from statusTab)
      if (statusTab !== 'all') {
        const campaignStatus = getCampaignStatus(campaign)
        if (campaignStatus.status !== statusTab) {
          return false
        }
      } else if (statusFilter.length > 0) {
        // Also check statusFilter for backward compatibility
        const campaignStatus = getCampaignStatus(campaign)
        if (!statusFilter.includes(campaignStatus.status)) {
          return false
        }
      }
      
      // Platform filter
      if (platformFilter.length > 0) {
        const campaignPlatforms = getUniquePlatforms(campaign.id)
        const matchesPlatform = platformFilter.some(platform => campaignPlatforms.includes(platform))
        if (!matchesPlatform) {
          return false
        }
      }
      
      return true
    })

    // Sort campaigns
    filtered.sort((a, b) => {
      let comparison = 0
      
      switch (sortBy) {
        case 'name':
          comparison = a.name.localeCompare(b.name)
          break
        case 'date':
          const dateA = a.startDate ? new Date(a.startDate).getTime() : 0
          const dateB = b.startDate ? new Date(b.startDate).getTime() : 0
          comparison = dateA - dateB
          break
        case 'status':
          const statusA = getCampaignStatus(a).status
          const statusB = getCampaignStatus(b).status
          comparison = statusA.localeCompare(statusB)
          break
        case 'created':
          const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0
          const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0
          comparison = createdA - createdB
          break
      }
      
      return sortOrder === 'asc' ? comparison : -comparison
    })

    return filtered
  }
  
  const filteredCampaigns = getFilteredCampaigns()

  // Reset to first page when filters change
  React.useEffect(() => {
    setCurrentPage(1)
  }, [statusTab, statusFilter, platformFilter, searchQuery, sortBy, sortOrder])

  // Pagination calculations
  const totalPages = Math.ceil(filteredCampaigns.length / rowsPerPage)
  const startIndex = (currentPage - 1) * rowsPerPage
  const endIndex = startIndex + rowsPerPage
  const paginatedCampaigns = filteredCampaigns.slice(startIndex, endIndex)

  // Calculate stats for status tabs
  const stats = React.useMemo(() => {
    return {
      planning: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'planning').length,
      in_review: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'in_review').length,
      scheduled: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'scheduled').length,
      running: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'running').length,
      published: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'published').length,
    }
  }, [workspaceCampaigns])

  // Calculate stats for scorecards


  const handleDeleteCampaign = async () => {
    if (!deletingCampaign || !user?.uid) return

    try {
      // Use API endpoint to delete campaign (handles Cloud Tasks cancellation and uses Admin SDK)
      const token = await user.getIdToken()
      const response = await fetch(`/api/campaigns/${deletingCampaign.id}/delete`, {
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
      
      await refreshPosts()
      setDeletingCampaign(null)
      
      const successMessage = result.postsDeleted > 0 
        ? t('delete.successWithPosts', { count: result.postsDeleted })
        : t('delete.success')
      toast.success(successMessage)
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error(error instanceof Error ? error.message : t('delete.error'))
    }
  }

  const handleCampaignClick = (campaign: Campaign) => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
  }

  const handleDeleteCampaignClick = (campaign: Campaign) => {
    setDeletingCampaign({ id: campaign.id, name: campaign.name })
  }

  const handleSortChange = (column: 'name' | 'date' | 'status' | 'created') => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(column)
      setSortOrder('asc')
    }
  }

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshPosts()
    } catch (error) {
      console.error('Error refreshing campaigns:', error)
    } finally {
      setIsRefreshing(false)
    }
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-background">
      <div className="max-w-[1600px] mx-auto py-4 sm:py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={Megaphone}
          action={
            <Button
              onClick={() => setIsCreateModalOpen(true)}
              className="bg-palette-dark hover:bg-palette-dark/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white font-semibold text-sm sm:text-base w-full sm:w-auto py-2.5 h-auto"
            >
              <Plus className="h-4 w-4 mr-2" />
              <span>{t('createCampaign')}</span>
            </Button>
          }
        />

        {/* Campaigns Table */}
        {campaignsLoading || filteredCampaigns.length > 0 || statusTab !== 'all' || statusFilter.length > 0 || platformFilter.length > 0 || searchQuery.trim().length > 0 ? (
          <>
            <CampaignsTableView
              campaigns={paginatedCampaigns}
              scheduledPosts={scheduledPosts}
              socialAccounts={socialAccounts}
              loading={campaignsLoading || isRefreshing}
              sortBy={sortBy}
              sortOrder={sortOrder}
              onSortChange={handleSortChange}
              onCampaignClick={handleCampaignClick}
              onDeleteCampaign={handleDeleteCampaignClick}
              platformFilter={platformFilter}
              statusTab={statusTab}
              stats={stats}
              onPlatformFilterChange={setPlatformFilter}
              onStatusTabChange={setStatusTab}
              onRefresh={handleRefresh}
              isRefreshing={isRefreshing}
            />

            {/* Pagination */}
            {!campaignsLoading && filteredCampaigns.length > 0 && (
              <div className="mt-6 flex items-center justify-between gap-4">
                {/* Rows per page selector */}
                <div className="flex items-center gap-2 text-sm text-palette-dark/70 dark:text-palette-cream/70">
                  <span>{t('pagination.rowsPerPage')}</span>
                  <Select
                    value={rowsPerPage.toString()}
                    onValueChange={(value) => {
                      setRowsPerPage(Number(value))
                      setCurrentPage(1)
                    }}
                  >
                    <SelectTrigger className="w-[70px] h-8 text-sm bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/10">
                      {[10, 25, 50, 100].map((value) => (
                        <SelectItem key={value} value={value.toString()} className="text-palette-dark dark:text-palette-cream">
                          {value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="ml-2">
                    {t('pagination.showing', {
                      start: filteredCampaigns.length === 0 ? 0 : startIndex + 1,
                      end: Math.min(endIndex, filteredCampaigns.length),
                      total: filteredCampaigns.length
                    })}
                  </span>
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

                        // Always show last page if there's more than one page
                        if (totalPages > 1) {
                          pages.push(totalPages)
                        }

                        return pages.map((page, idx) => {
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
                                    ? "bg-palette-dark text-white dark:bg-palette-orange dark:text-palette-cream border-0 shadow-sm hover:bg-palette-dark/90 dark:hover:bg-palette-orange/90 font-semibold"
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
          </>
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title={t('noCampaigns.title')}
            description={t('noCampaigns.description')}
            action={{
              label: t('createCampaign'),
              onClick: () => setIsCreateModalOpen(true),
              icon: Plus,
            }}
          />
        ) : (
          <EmptyState
            icon={Megaphone}
            title={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 ? t('noMatches.title') : t('noCampaigns.title')}
            description={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 
              ? t('noMatches.description')
              : t('noCampaigns.description')}
            action={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 ? undefined : {
              label: t('createCampaign'),
              icon: Plus,
              onClick: () => setIsCreateModalOpen(true),
            }}
          />
        )}

      </div>

      {/* Delete Campaign Confirmation Dialog */}
      <AlertDialog open={!!deletingCampaign} onOpenChange={(open) => !open && setDeletingCampaign(null)}>
        <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-palette-navy dark:text-palette-cream">
              {t('delete.title')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-gray-600 dark:text-palette-cream/70">
              {t('delete.confirm', { name: deletingCampaign?.name || '' })} 
              {' '}{t('delete.description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white dark:bg-palette-dark-lighter border-palette-navy/20 dark:border-palette-cream/10 text-palette-navy dark:text-palette-cream hover:bg-white/80 dark:hover:bg-palette-dark-lighter/50">
              {t('delete.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteCampaign}
              className="bg-red-600 text-white hover:bg-red-700 dark:hover:bg-red-600/90"
            >
              {t('delete.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Post Details Modal */}
      {selectedPost && (
        <PostDetailsModal
          post={selectedPost}
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
          socialAccounts={socialAccounts}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
        />
      )}

      {/* Create Campaign Modal */}
      <CreateCampaignModal
        open={isCreateModalOpen}
        onOpenChange={setIsCreateModalOpen}
        workspaceId={workspaceId}
      />
    </div>
  )
}

