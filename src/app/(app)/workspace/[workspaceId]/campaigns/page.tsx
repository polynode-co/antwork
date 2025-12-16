"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Plus, Megaphone } from 'lucide-react'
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
import { PostPreviewDialog } from '@/components/posts/previews/post-preview-dialog'
import { CampaignsTableView } from '@/components/campaigns/tables/campaigns-table-view'
import { ScheduledPost } from '@/types/database'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { getCampaignStatus } from '@/lib/campaign-status'
import { CreateCampaignModal } from '@/components/campaigns/create-campaign-modal'
import { DatabaseService } from '@/services/database-service'
import { BrandDNA } from '@/types/database'
import { 
  calculateBrandIdentityCompletion, 
  calculateTargetAudienceCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'


export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshData } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const router = useRouter()
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = React.useState(false)
  
  // Brand DNA completion state
  const [brandDnaCompletion, setBrandDnaCompletion] = React.useState<{
    brandIdentity: number
    targetAudience: number
    contentGuidelines: number
  }>({
    brandIdentity: 0,
    targetAudience: 0,
    contentGuidelines: 0
  })

  // Auto-open modal if create query parameter is present
  React.useEffect(() => {
    if (searchParams.get('create') === 'true') {
      setIsCreateModalOpen(true)
      // Remove query parameter from URL
      router.replace(`/workspace/${workspaceId}/campaigns`, { scroll: false })
    }
  }, [searchParams, router, workspaceId])

  // Load Brand DNA completion data
  React.useEffect(() => {
    const loadBrandDnaCompletion = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA
          const brandIdentityCompletion = calculateBrandIdentityCompletion(brandDna)
          const targetAudienceCompletion = calculateTargetAudienceCompletion(brandDna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(brandDna)
          
          setBrandDnaCompletion({
            brandIdentity: brandIdentityCompletion,
            targetAudience: targetAudienceCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // If no brand DNA exists, all sections are 0% complete
          setBrandDnaCompletion({
            brandIdentity: 0,
            targetAudience: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA completion:', error)
        setBrandDnaCompletion({
          brandIdentity: 0,
          targetAudience: 0,
          contentGuidelines: 0
        })
      }
    }
    
    loadBrandDnaCompletion()
  }, [currentWorkspace])

  // Check if campaign creation is enabled (all three sections must be at 100%)
  const isCampaignCreationEnabled = React.useMemo(() => {
    return brandDnaCompletion.brandIdentity === 100 &&
           brandDnaCompletion.targetAudience === 100 &&
           brandDnaCompletion.contentGuidelines === 100
  }, [brandDnaCompletion])

  // Get incomplete sections for tooltip message
  const getIncompleteSectionsMessage = React.useMemo(() => {
    const incomplete: string[] = []
    if (brandDnaCompletion.brandIdentity < 100) {
      incomplete.push(`Brand Identity (${brandDnaCompletion.brandIdentity}%)`)
    }
    if (brandDnaCompletion.targetAudience < 100) {
      incomplete.push(`Target Audience (${brandDnaCompletion.targetAudience}%)`)
    }
    if (brandDnaCompletion.contentGuidelines < 100) {
      incomplete.push(`Content Guidelines (${brandDnaCompletion.contentGuidelines}%)`)
    }
    
    if (incomplete.length === 0) return ''
    return `Complete the following Brand DNA sections to create campaigns: ${incomplete.join(', ')}`
  }, [brandDnaCompletion])
  
  // Selected post for preview
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  
  // Filter state
  const [searchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [sortBy, setSortBy] = React.useState<'name' | 'date' | 'status' | 'created'>('name')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('asc')
  const [statusTab, setStatusTab] = React.useState<'planning' | 'in_review' | 'scheduled' | 'running' | 'published' | 'paused' | 'all'>('all')

  // Get all posts for a campaign
  const getCampaignPosts = React.useCallback((campaignId: string) => {
    return scheduledPosts
      .filter(post => post.campaignId === campaignId)
      .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
  }, [scheduledPosts])

  // Get unique platforms from campaign posts
  const getUniquePlatforms = (campaignId: string) => {
    const platformSet = new Set<string>()
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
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
  
  // Calculate stats for status tabs
  const stats = React.useMemo(() => {
    return {
      planning: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'planning').length,
      in_review: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'in_review').length,
      scheduled: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'scheduled').length,
      running: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'running').length,
      published: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'published').length,
      paused: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'paused').length,
    }
  }, [workspaceCampaigns])

  // Calculate stats for scorecards


  const handleDeleteCampaign = async () => {
    if (!deletingCampaign || !user?.uid) return

    try {
      // Use API endpoint to delete campaign (handles Cloud Tasks cancellation and uses Admin SDK)
      const response = await fetch(`/api/campaigns/${deletingCampaign.id}/delete`, {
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
      setDeletingCampaign(null)
      
      const successMessage = result.postsDeleted > 0 
        ? `Campaign and ${result.postsDeleted} associated posts deleted successfully!`
        : 'Campaign deleted successfully!'
      toast.success(successMessage)
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error(error instanceof Error ? error.message : "Failed to delete campaign")
    }
  }

  const handleCampaignClick = (campaign: Campaign) => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
  }

  const handleEditCampaign = (campaign: Campaign) => {
    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/edit`)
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
    await refreshData()
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-white">
      <div className="max-w-[1600px] mx-auto py-4 sm:py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title="Campaigns"
          subtitle="Organize and manage your social media campaigns"
          icon={Megaphone}
          action={
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div>
                  <Button
                    onClick={() => setIsCreateModalOpen(true)}
                    disabled={!isCampaignCreationEnabled}
                    className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold text-sm sm:text-base w-full sm:w-auto py-2.5 h-auto disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    <span>Create Campaign</span>
                  </Button>
                </div>
              </TooltipTrigger>
              {!isCampaignCreationEnabled && (
                <TooltipContent className="bg-gray-800 text-white max-w-md">
                  <p>{getIncompleteSectionsMessage}</p>
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
          }
        />

        {/* Campaigns Table */}
        {campaignsLoading || filteredCampaigns.length > 0 || statusTab !== 'all' || statusFilter.length > 0 || platformFilter.length > 0 || searchQuery.trim().length > 0 ? (
          <CampaignsTableView
            campaigns={filteredCampaigns}
            scheduledPosts={scheduledPosts}
            socialAccounts={socialAccounts}
            loading={campaignsLoading}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortChange={handleSortChange}
            onCampaignClick={handleCampaignClick}
            onEditCampaign={handleEditCampaign}
            onDeleteCampaign={handleDeleteCampaignClick}
            platformFilter={platformFilter}
            statusTab={statusTab}
            stats={stats}
            onPlatformFilterChange={setPlatformFilter}
            onStatusTabChange={setStatusTab}
            onRefresh={handleRefresh}
          />
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title="No campaigns yet"
            description={
              isCampaignCreationEnabled 
                ? "Create your first campaign to organize and schedule your social media posts"
                : getIncompleteSectionsMessage || "Complete your Brand DNA to create campaigns"
            }
            action={isCampaignCreationEnabled ? {
              label: 'Create Campaign',
              onClick: () => setIsCreateModalOpen(true),
              icon: Plus,
            } : undefined}
          />
        ) : (
          <EmptyState
            icon={Megaphone}
            title={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 ? "No campaigns match your filters" : "No campaigns yet"}
            description={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 
              ? "Try adjusting your search or filters to find what you're looking for"
              : isCampaignCreationEnabled 
                ? "Create your first campaign to organize and schedule your social media posts"
                : getIncompleteSectionsMessage || "Complete your Brand DNA to create campaigns"}
            action={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 || !isCampaignCreationEnabled ? undefined : {
              label: 'Create Campaign',
              icon: Plus,
              onClick: () => setIsCreateModalOpen(true),
            }}
          />
        )}

      </div>

      {/* Delete Campaign Confirmation Dialog */}
      <AlertDialog open={!!deletingCampaign} onOpenChange={(open) => !open && setDeletingCampaign(null)}>
        <AlertDialogContent className="bg-white border-gray-200">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Campaign</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <span className="font-semibold">{deletingCampaign?.name}</span>? 
              All associated posts will be permanently deleted. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-white border-palette-navy/20 text-palette-navy hover:bg-white/80">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteCampaign}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Delete Campaign
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={selectedPost ? campaigns.find(c => c.id === selectedPost.campaignId) : undefined}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            await refreshData()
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

