"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Plus, Megaphone, CalendarDays, Repeat, FileText, ChevronDown, ChevronUp, PlayCircle, Clock, CheckCircle2, AlertCircle, Lightbulb, Eye } from 'lucide-react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import { PostsTable } from '@/components/posts/tables/posts-table'
import { FiltersSearch } from '@/components/ui/filters-search'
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
  
  // Track which campaigns have expanded upcoming posts
  const [expandedCampaigns, setExpandedCampaigns] = React.useState<Set<string>>(new Set())
  
  // Selected post for preview
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  
  // Filter state
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [sortBy, setSortBy] = React.useState<'name' | 'date' | 'status'>('name')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('asc')
  
  // Grouping state
  const [collapsedGroups, setCollapsedGroups] = React.useState<{
    planning: boolean
    inReview: boolean
    scheduled: boolean
    running: boolean
    published: boolean
    paused: boolean
  }>({
    planning: false,
    inReview: false,
    scheduled: false,
    running: false,
    published: false,
    paused: false
  })

  const toggleGroup = (group: 'planning' | 'inReview' | 'scheduled' | 'running' | 'published' | 'paused') => {
    setCollapsedGroups(prev => ({
      ...prev,
      [group]: !prev[group]
    }))
  }
  
  const toggleCampaignPosts = (campaignId: string) => {
    setExpandedCampaigns(prev => {
      const updated = new Set(prev)
      if (updated.has(campaignId)) {
        updated.delete(campaignId)
      } else {
        updated.add(campaignId)
      }
      return updated
    })
  }


  // Get posts count for each campaign
  const getCampaignPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId).length
  }

  // Get all posts for a campaign
  const getCampaignPosts = React.useCallback((campaignId: string) => {
    return scheduledPosts
      .filter(post => post.campaignId === campaignId)
      .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
  }, [scheduledPosts])

  // Group posts by status
  const getGroupedCampaignPosts = (campaignId: string) => {
    const now = new Date()
    const posts = getCampaignPosts(campaignId)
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

    posts.forEach(post => {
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
    groups.scheduled.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
    groups.published.sort((a, b) => {
      const dateA = a.publishedAt?.getTime() || a.scheduledFor.getTime()
      const dateB = b.publishedAt?.getTime() || b.scheduledFor.getTime()
      return dateB - dateA
    })
    groups.draft.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    groups.failed.sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())

    return groups
  }

  // Track collapsed groups for each campaign
  const [collapsedPostGroups, setCollapsedPostGroups] = React.useState<Record<string, {
    scheduled: boolean
    published: boolean
    draft: boolean
    failed: boolean
  }>>({})

  const togglePostGroup = (campaignId: string, group: 'scheduled' | 'published' | 'draft' | 'failed') => {
    setCollapsedPostGroups(prev => ({
      ...prev,
      [campaignId]: {
        ...prev[campaignId],
        [group]: !prev[campaignId]?.[group]
      }
    }))
  }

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

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)

  // Filter campaigns
  const getFilteredCampaigns = () => {
    const filtered = workspaceCampaigns.filter(campaign => {
      // Search filter
      if (searchQuery && !campaign.name.toLowerCase().includes(searchQuery.toLowerCase()) && 
          !(campaign.description?.toLowerCase().includes(searchQuery.toLowerCase()))) {
        return false
      }
      
      // Status filter
      if (statusFilter.length > 0) {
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
      }
      
      return sortOrder === 'asc' ? comparison : -comparison
    })

    return filtered
  }
  
  const filteredCampaigns = getFilteredCampaigns()
  
  // Group campaigns by status
  const groupedCampaigns = React.useMemo(() => {
    const groups: {
      planning: Campaign[]
      inReview: Campaign[]
      scheduled: Campaign[]
      running: Campaign[]
      published: Campaign[]
      paused: Campaign[]
    } = {
      planning: [],
      inReview: [],
      scheduled: [],
      running: [],
      published: [],
      paused: []
    }

    filteredCampaigns.forEach(campaign => {
      const status = getCampaignStatus(campaign)
      if (status.status === 'planning') {
        groups.planning.push(campaign)
      } else if (status.status === 'in_review') {
        groups.inReview.push(campaign)
      } else if (status.status === 'scheduled') {
        groups.scheduled.push(campaign)
      } else if (status.status === 'running') {
        groups.running.push(campaign)
      } else if (status.status === 'published') {
        groups.published.push(campaign)
      } else if (status.status === 'paused') {
        groups.paused.push(campaign)
      }
    })

    // Sort each group based on sortBy and sortOrder
    Object.keys(groups).forEach(key => {
      groups[key as keyof typeof groups].sort((a, b) => {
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
            // Already grouped by status, so just sort by name within each group
            comparison = a.name.localeCompare(b.name)
            break
        }
        
        return sortOrder === 'asc' ? comparison : -comparison
      })
    })

    return groups
  }, [filteredCampaigns, sortBy, sortOrder])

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

        {/* Filters and Search */}
        {!campaignsLoading && (
          <FiltersSearch
            searchPlaceholder="Search campaigns by name or description..."
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            hideSearchBar={true}
            hideTitle={true}
            statusFilter={{
                options: [
                  { value: 'scheduled', label: 'Scheduled' },
                  { value: 'running', label: 'Running' },
                  { value: 'planning', label: 'Planning' },
                  { value: 'in_review', label: 'In Review' },
                  { value: 'published', label: 'Published' },
                  { value: 'paused', label: 'Paused' },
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
            sortOptions={[
              { value: 'name-asc', label: 'Name (A-Z)' },
              { value: 'name-desc', label: 'Name (Z-A)' },
              { value: 'date-asc', label: 'Date (Oldest)' },
              { value: 'date-desc', label: 'Date (Newest)' },
              { value: 'status-asc', label: 'Status (A-Z)' },
              { value: 'status-desc', label: 'Status (Z-A)' },
            ]}
            sortValue={`${sortBy}-${sortOrder}`}
            onSortChange={(value) => {
              const [field, order] = value.split('-')
              setSortBy(field as 'name' | 'date' | 'status')
              setSortOrder(order as 'asc' | 'desc')
            }}
            className="mb-6"
          />
        )}

        {/* Campaigns List */}
        {campaignsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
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
          <div className="space-y-6">
            {filteredCampaigns.length === 0 ? (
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
            ) : (
              <div className="space-y-8">
                {/* Planning Campaigns */}
                {groupedCampaigns.planning.length > 0 && (
                  <div>
                    <button
                      onClick={() => toggleGroup('planning')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <Lightbulb className="h-5 w-5 text-yellow-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        Planning ({groupedCampaigns.planning.length})
                      </h2>
                      {collapsedGroups.planning ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.planning && (
                      <div className="space-y-6">
                        {groupedCampaigns.planning.map((campaign) => {
                          const postsCount = getCampaignPostsCount(campaign.id)
                          const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
              
                          return (
                            <Card 
                              key={campaign.id} 
                              className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button')) return
                                if ((e.target as HTMLElement).closest('a')) return
                                if ((e.target as HTMLElement).tagName === 'H3') return
                                toggleCampaignPosts(campaign.id)
                              }}
                            >
                              <CardContent className="py-3 px-3 sm:px-4">
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                                  <div className="relative flex-shrink-0">
                                    <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                                      <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                                    </div>
                                  </div>
                                  <h3 
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                                    }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                                  >
                                    {campaign.name}
                                  </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                                    <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                                      {campaignStatus.label}
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                                      <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                      <span className="whitespace-nowrap">
                                        {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                        {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                                      <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                                      <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                                    </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                                        <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                        <span>{postsCount}</span>
                                      </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                                </span>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isExpanded && (
                                  <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const groupedPosts = getGroupedCampaignPosts(campaign.id)
                                      const totalPosts = groupedPosts.scheduled.length + groupedPosts.published.length + groupedPosts.draft.length + groupedPosts.failed.length
                                      const campaignPostGroups = collapsedPostGroups[campaign.id] || {
                                        scheduled: false,
                                        published: false,
                                        draft: false,
                                        failed: false
                                      }

                                      if (totalPosts === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }

                                      return (
                                        <div className="space-y-6">
                                          {/* Scheduled Posts */}
                                          {groupedPosts.scheduled.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'scheduled')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <Clock className="h-4 w-4 text-blue-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Scheduled ({groupedPosts.scheduled.length})
                                                </h3>
                                                {campaignPostGroups.scheduled ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.scheduled && (
                                                <PostsTable
                                                  posts={groupedPosts.scheduled}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Published Posts */}
                                          {groupedPosts.published.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'published')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Published ({groupedPosts.published.length})
                                                </h3>
                                                {campaignPostGroups.published ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.published && (
                                                <PostsTable
                                                  posts={groupedPosts.published}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Draft Posts */}
                                          {groupedPosts.draft.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'draft')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <FileText className="h-4 w-4 text-gray-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Drafts ({groupedPosts.draft.length})
                                                </h3>
                                                {campaignPostGroups.draft ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.draft && (
                                                <PostsTable
                                                  posts={groupedPosts.draft}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Failed Posts */}
                                          {groupedPosts.failed.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'failed')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <AlertCircle className="h-4 w-4 text-red-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Failed ({groupedPosts.failed.length})
                                                </h3>
                                                {campaignPostGroups.failed ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.failed && (
                                                <PostsTable
                                                  posts={groupedPosts.failed}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )
                                    })()}
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* In Review Campaigns */}
                {groupedCampaigns.inReview.length > 0 && (
                  <div>
                    <button
                      onClick={() => toggleGroup('inReview')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <Eye className="h-5 w-5 text-purple-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        In Review ({groupedCampaigns.inReview.length})
                      </h2>
                      {collapsedGroups.inReview ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.inReview && (
                      <div className="space-y-6">
                        {groupedCampaigns.inReview.map((campaign) => {
                          const postsCount = getCampaignPostsCount(campaign.id)
                          const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
              
                          return (
                            <Card 
                              key={campaign.id} 
                              className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button')) return
                                if ((e.target as HTMLElement).closest('a')) return
                                if ((e.target as HTMLElement).tagName === 'H3') return
                                toggleCampaignPosts(campaign.id)
                              }}
                            >
                              <CardContent className="py-3 px-3 sm:px-4">
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                                  <div className="relative flex-shrink-0">
                                    <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                                      <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                                    </div>
                                  </div>
                                  <h3 
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                                    }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                                  >
                                    {campaign.name}
                                  </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                                    <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                                      {campaignStatus.label}
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                                      <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                      <span className="whitespace-nowrap">
                                        {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                        {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                                      <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                                      <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                                    </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                                        <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                        <span>{postsCount}</span>
                                      </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                                </span>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isExpanded && (
                                  <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const groupedPosts = getGroupedCampaignPosts(campaign.id)
                                      const totalPosts = groupedPosts.scheduled.length + groupedPosts.published.length + groupedPosts.draft.length + groupedPosts.failed.length
                                      const campaignPostGroups = collapsedPostGroups[campaign.id] || {
                                        scheduled: false,
                                        published: false,
                                        draft: false,
                                        failed: false
                                      }

                                      if (totalPosts === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }

                                      return (
                                        <div className="space-y-6">
                                          {/* Scheduled Posts */}
                                          {groupedPosts.scheduled.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'scheduled')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <Clock className="h-4 w-4 text-blue-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Scheduled ({groupedPosts.scheduled.length})
                                                </h3>
                                                {campaignPostGroups.scheduled ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.scheduled && (
                                                <PostsTable
                                                  posts={groupedPosts.scheduled}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Published Posts */}
                                          {groupedPosts.published.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'published')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Published ({groupedPosts.published.length})
                                                </h3>
                                                {campaignPostGroups.published ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.published && (
                                                <PostsTable
                                                  posts={groupedPosts.published}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Draft Posts */}
                                          {groupedPosts.draft.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'draft')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <FileText className="h-4 w-4 text-gray-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Drafts ({groupedPosts.draft.length})
                                                </h3>
                                                {campaignPostGroups.draft ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.draft && (
                                                <PostsTable
                                                  posts={groupedPosts.draft}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Failed Posts */}
                                          {groupedPosts.failed.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'failed')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <AlertCircle className="h-4 w-4 text-red-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Failed ({groupedPosts.failed.length})
                                                </h3>
                                                {campaignPostGroups.failed ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.failed && (
                                                <PostsTable
                                                  posts={groupedPosts.failed}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )
                                    })()}
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Scheduled Campaigns */}
                {groupedCampaigns.scheduled.length > 0 && (
                  <div>
                    <button
                      onClick={() => toggleGroup('scheduled')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <Clock className="h-5 w-5 text-blue-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        Scheduled ({groupedCampaigns.scheduled.length})
                      </h2>
                      {collapsedGroups.scheduled ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.scheduled && (
                      <div className="space-y-6">
                        {groupedCampaigns.scheduled.map((campaign) => {
              const postsCount = getCampaignPostsCount(campaign.id)
              const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
              
              return (
                <Card 
                  key={campaign.id} 
                  className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return
                    if ((e.target as HTMLElement).closest('a')) return
                    if ((e.target as HTMLElement).tagName === 'H3') return
                    toggleCampaignPosts(campaign.id)
                  }}
                >
                  <CardContent className="py-3 px-3 sm:px-4">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                      <div className="relative flex-shrink-0">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                          <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                        </div>
                      </div>
                        <h3 
                          onClick={(e) => {
                            e.stopPropagation()
                            router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                          }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                        >
                          {campaign.name}
                        </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                      <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                        {campaignStatus.label}
                      </div>
                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                        <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                        <span className="whitespace-nowrap">
                          {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                          {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                        <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                        <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                      </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                                        <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                        <span>{postsCount}</span>
                      </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                                </span>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isExpanded && (
                                  <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const groupedPosts = getGroupedCampaignPosts(campaign.id)
                                      const totalPosts = groupedPosts.scheduled.length + groupedPosts.published.length + groupedPosts.draft.length + groupedPosts.failed.length
                                      const campaignPostGroups = collapsedPostGroups[campaign.id] || {
                                        scheduled: false,
                                        published: false,
                                        draft: false,
                                        failed: false
                                      }

                                      if (totalPosts === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }

                                      return (
                                        <div className="space-y-6">
                                          {/* Scheduled Posts */}
                                          {groupedPosts.scheduled.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'scheduled')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <Clock className="h-4 w-4 text-blue-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Scheduled ({groupedPosts.scheduled.length})
                                                </h3>
                                                {campaignPostGroups.scheduled ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.scheduled && (
                                                <PostsTable
                                                  posts={groupedPosts.scheduled}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                        </div>
                      )}

                                          {/* Published Posts */}
                                          {groupedPosts.published.length > 0 && (
                                            <div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'published')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Published ({groupedPosts.published.length})
                                                </h3>
                                                {campaignPostGroups.published ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.published && (
                                                <PostsTable
                                                  posts={groupedPosts.published}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Draft Posts */}
                                          {groupedPosts.draft.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'draft')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <FileText className="h-4 w-4 text-gray-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Drafts ({groupedPosts.draft.length})
                                                </h3>
                                                {campaignPostGroups.draft ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.draft && (
                                                <PostsTable
                                                  posts={groupedPosts.draft}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Failed Posts */}
                                          {groupedPosts.failed.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'failed')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <AlertCircle className="h-4 w-4 text-red-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Failed ({groupedPosts.failed.length})
                                                </h3>
                                                {campaignPostGroups.failed ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.failed && (
                                                <PostsTable
                                                  posts={groupedPosts.failed}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )
                                    })()}
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                        </div>
                      )}

                {/* Running Campaigns */}
                {groupedCampaigns.running.length > 0 && (
                  <div>
                        <button
                      onClick={() => toggleGroup('running')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <PlayCircle className="h-5 w-5 text-orange-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        Running ({groupedCampaigns.running.length})
                      </h2>
                      {collapsedGroups.running ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.running && (
                      <div className="space-y-6">
                        {groupedCampaigns.running.map((campaign) => {
                          const postsCount = getCampaignPostsCount(campaign.id)
                          const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
                          
                          return (
                            <Card 
                              key={campaign.id} 
                              className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                          onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button')) return
                                if ((e.target as HTMLElement).closest('a')) return
                                if ((e.target as HTMLElement).tagName === 'H3') return
                            toggleCampaignPosts(campaign.id)
                          }}
                            >
                              <CardContent className="py-3 px-3 sm:px-4">
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                                  <div className="relative flex-shrink-0">
                                    <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                                      <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                                    </div>
                                  </div>
                                  <h3 
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                                    }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                                  >
                                    {campaign.name}
                                  </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                                    <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                                      {campaignStatus.label}
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                                      <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                      <span className="whitespace-nowrap">
                                        {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                        {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                                      <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                                      <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                                    </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                          <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                        <span>{postsCount}</span>
                                      </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                                </span>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isExpanded && (
                                  <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const groupedPosts = getGroupedCampaignPosts(campaign.id)
                                      const totalPosts = groupedPosts.scheduled.length + groupedPosts.published.length + groupedPosts.draft.length + groupedPosts.failed.length
                                      const campaignPostGroups = collapsedPostGroups[campaign.id] || {
                                        scheduled: false,
                                        published: false,
                                        draft: false,
                                        failed: false
                                      }

                                      if (totalPosts === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }

                                      return (
                                        <div className="space-y-6">
                                          {/* Scheduled Posts */}
                                          {groupedPosts.scheduled.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'scheduled')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <Clock className="h-4 w-4 text-blue-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Scheduled ({groupedPosts.scheduled.length})
                                                </h3>
                                                {campaignPostGroups.scheduled ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                          )}
                        </button>
                                              {!campaignPostGroups.scheduled && (
                                                <PostsTable
                                                  posts={groupedPosts.scheduled}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}

                                          {/* Published Posts */}
                                          {groupedPosts.published.length > 0 && (
                                            <div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'published')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Published ({groupedPosts.published.length})
                                                </h3>
                                                {campaignPostGroups.published ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                          </button>
                                              {!campaignPostGroups.published && (
                                                <PostsTable
                                                  posts={groupedPosts.published}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                        </div>
                                          )}

                                          {/* Draft Posts */}
                                          {groupedPosts.draft.length > 0 && (
                                            <div>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'draft')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <FileText className="h-4 w-4 text-gray-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Drafts ({groupedPosts.draft.length})
                                                </h3>
                                                {campaignPostGroups.draft ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.draft && (
                                                <PostsTable
                                                  posts={groupedPosts.draft}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                                    setSelectedPost(post)
                                                  }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                      )}
                    </div>
                                          )}

                                          {/* Failed Posts */}
                                          {groupedPosts.failed.length > 0 && (
                                            <div>
                                              <button
                              onClick={(e) => {
                                e.stopPropagation()
                                                  togglePostGroup(campaign.id, 'failed')
                                                }}
                                                className="mb-3 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                                              >
                                                <AlertCircle className="h-4 w-4 text-red-600" />
                                                <h3 className="text-sm font-semibold text-palette-navy flex-1">
                                                  Failed ({groupedPosts.failed.length})
                                                </h3>
                                                {campaignPostGroups.failed ? (
                                                  <ChevronDown className="h-4 w-4 text-palette-navy/60" />
                                                ) : (
                                                  <ChevronUp className="h-4 w-4 text-palette-navy/60" />
                                                )}
                                              </button>
                                              {!campaignPostGroups.failed && (
                                                <PostsTable
                                                  posts={groupedPosts.failed}
                                                  campaigns={[campaign]}
                                                  socialAccounts={socialAccounts}
                                                  onPostClick={(post) => {
                                setSelectedPost(post)
                              }}
                                                  showCheckboxes={false}
                                                  showActions={false}
                                                />
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      )
                                    })()}
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Finished Campaigns */}
                {groupedCampaigns.published.length > 0 && (
                  <div>
                          <button
                      onClick={() => toggleGroup('published')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <CheckCircle2 className="h-5 w-5 text-purple-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        Published ({groupedCampaigns.published.length})
                      </h2>
                      {collapsedGroups.published ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.published && (
                      <div className="space-y-6">
                        {groupedCampaigns.published.map((campaign) => {
                          const postsCount = getCampaignPostsCount(campaign.id)
                          const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
                          
                          return (
                            <Card 
                              key={campaign.id} 
                              className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button')) return
                                if ((e.target as HTMLElement).closest('a')) return
                                if ((e.target as HTMLElement).tagName === 'H3') return
                                toggleCampaignPosts(campaign.id)
                              }}
                            >
                              <CardContent className="py-3 px-3 sm:px-4">
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                                  <div className="relative flex-shrink-0">
                                    <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                                      <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                                    </div>
                                  </div>
                                  <h3 
                            onClick={(e) => {
                              e.stopPropagation()
                                      router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                                    }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                                  >
                                    {campaign.name}
                                  </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                                    <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                                      {campaignStatus.label}
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                                      <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                      <span className="whitespace-nowrap">
                                        {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                        {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                </span>
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                                      <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                                      <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                                    </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                                        <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                        <span>{postsCount}</span>
                        </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                </span>
                      )}
                              </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const campaignPosts = getCampaignPosts(campaign.id)
                                      if (campaignPosts.length === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }
                                      return (
                                        <PostsTable
                                          posts={campaignPosts}
                                          campaigns={[campaign]}
                                          socialAccounts={socialAccounts}
                                          onPostClick={(post) => {
                                            setSelectedPost(post)
                                          }}
                                          showCheckboxes={false}
                                          showActions={false}
                                        />
                                      )
                                    })()}
                                  </div>
                                )}
                              </CardContent>
                            </Card>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Paused Campaigns */}
                {groupedCampaigns.paused.length > 0 && (
                  <div>
                    <button
                      onClick={() => toggleGroup('paused')}
                      className="mb-4 flex items-center gap-2 w-full text-left hover:opacity-80 transition-opacity"
                    >
                      <Clock className="h-5 w-5 text-gray-600" />
                      <h2 className="text-lg font-semibold text-palette-navy flex-1">
                        Paused ({groupedCampaigns.paused.length})
                      </h2>
                      {collapsedGroups.paused ? (
                        <ChevronDown className="h-5 w-5 text-palette-navy/60" />
                      ) : (
                        <ChevronUp className="h-5 w-5 text-palette-navy/60" />
                      )}
                    </button>
                    {!collapsedGroups.paused && (
                      <div className="space-y-6">
                        {groupedCampaigns.paused.map((campaign) => {
                          const postsCount = getCampaignPostsCount(campaign.id)
                          const isExpanded = expandedCampaigns.has(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign)
                          const uniquePlatforms = getUniquePlatforms(campaign.id)
                          
                          return (
                            <Card 
                              key={campaign.id} 
                              className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                              onClick={(e) => {
                                if ((e.target as HTMLElement).closest('button')) return
                                if ((e.target as HTMLElement).closest('a')) return
                                if ((e.target as HTMLElement).tagName === 'H3') return
                                toggleCampaignPosts(campaign.id)
                              }}
                            >
                              <CardContent className="py-3 px-3 sm:px-4">
                                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                                  <div className="relative flex-shrink-0">
                                    <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                                      <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                                    </div>
                                  </div>
                                  <h3 
                              onClick={(e) => {
                                e.stopPropagation()
                                      router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                                    }}
                                    className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all whitespace-nowrap flex-shrink-0 min-w-fit"
                                    title={`View ${campaign.name} details`}
                                  >
                                    {campaign.name}
                                  </h3>
                                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap ml-auto">
                                    <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                                      {campaignStatus.label}
                                    </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                                      <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                      <span className="whitespace-nowrap">
                                        {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                        {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                </span>
                              </div>
                                    <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                                      <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                                      <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                                    </div>
                                    {postsCount > 0 && (
                                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0">
                                        <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                                        <span>{postsCount}</span>
                                      </div>
                                    )}
                                    {uniquePlatforms.length > 0 && (
                                      <div className="flex items-center gap-4 shrink-0">
                                        {uniquePlatforms.map((platform) => {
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
                                                  width={18}
                                                  height={18}
                                                  className="object-contain"
                                                />
                                              ) : (
                                                <span className="text-[10px] font-semibold text-gray-600">
                                                  {platform.charAt(0).toUpperCase()}
                                  </span>
                                              )}
                              </div>
                                          )
                                        })}
                            </div>
                                    )}
                        </div>
                                </div>
                                {isExpanded && (
                                  <div className="mt-3 pt-3 border-t border-gray-200">
                                    {(() => {
                                      const campaignPosts = getCampaignPosts(campaign.id)
                                      if (campaignPosts.length === 0) {
                                        return (
                                          <div className="text-center py-8 text-sm text-gray-500">
                                            No posts for this campaign yet
                                          </div>
                                        )
                                      }
                                      return (
                                        <PostsTable
                                          posts={campaignPosts}
                                          campaigns={[campaign]}
                                          socialAccounts={socialAccounts}
                                          onPostClick={(post) => {
                                            setSelectedPost(post)
                                          }}
                                          showCheckboxes={false}
                                          showActions={false}
                                        />
                                      )
                                    })()}
                      </div>
                    )}
                  </CardContent>
                </Card>
                )
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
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
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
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

