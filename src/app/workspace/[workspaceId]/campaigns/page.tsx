"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter } from 'next/navigation'
import { Plus, Megaphone, CalendarDays, Repeat, FileText, ChevronDown, ChevronUp, PlayCircle, Clock, CheckCircle2, AlertCircle, Sparkles, Lightbulb, Eye } from 'lucide-react'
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
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { PostsTable } from '@/components/posts/posts-table'
import { FiltersSearch } from '@/components/ui/filters-search'
import { ScheduledPost } from '@/types/database'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { getCampaignStatus } from '@/lib/campaign-status'


export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshData } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  
  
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
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest', 'discord']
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
      case 'discord':
        return '/discord-logo.svg'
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
        const campaignPosts = getCampaignPosts(campaign.id)
        const campaignStatus = getCampaignStatus(campaign, campaignPosts, false) // Default hasPlan to false for list view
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
          const statusA = getCampaignStatus(a, getCampaignPosts(a.id), false).status
          const statusB = getCampaignStatus(b, getCampaignPosts(b.id), false).status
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
      const campaignPosts = getCampaignPosts(campaign.id)
      const status = getCampaignStatus(campaign, campaignPosts, false)
      if (status.status === 'planning') {
        groups.planning.push(campaign)
      } else if (status.status === 'in review') {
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
  }, [filteredCampaigns, sortBy, sortOrder, getCampaignPosts])

  // Calculate stats for scorecards
  const campaignStats = {
    total: workspaceCampaigns.length,
    planning: workspaceCampaigns.filter(c => getCampaignStatus(c, getCampaignPosts(c.id), false).status === 'planning').length,
    inReview: workspaceCampaigns.filter(c => getCampaignStatus(c, getCampaignPosts(c.id), false).status === 'in review').length,
    running: workspaceCampaigns.filter(c => getCampaignStatus(c, getCampaignPosts(c.id), false).status === 'running').length,
    scheduled: workspaceCampaigns.filter(c => getCampaignStatus(c, getCampaignPosts(c.id), false).status === 'scheduled').length,
    published: workspaceCampaigns.filter(c => getCampaignStatus(c, getCampaignPosts(c.id), false).status === 'published').length,
    totalPosts: workspaceCampaigns.reduce((sum, c) => sum + getCampaignPostsCount(c.id), 0),
  }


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
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 md:p-8">
        {/* Header */}
        <PageHeader
          title="Campaigns"
          subtitle="Organize and manage your social media campaigns"
          icon={Megaphone}
          action={
          <Button
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/create`)}
            className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold text-sm sm:text-base w-full sm:w-auto"
          >
            <Plus className="h-4 w-4 mr-2" />
            <span>Create Campaign</span>
          </Button>
          }
        />

        {/* Stats Overview */}
        {!campaignsLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-yellow-50 rounded-lg flex items-center justify-center">
                    <Lightbulb className="h-6 w-6 text-yellow-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.planning}
                    </p>
                    <p className="text-sm text-gray-500">Planning</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-purple-50 rounded-lg flex items-center justify-center">
                    <Eye className="h-6 w-6 text-purple-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.inReview}
                    </p>
                    <p className="text-sm text-gray-500">In Review</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-blue-50 rounded-lg flex items-center justify-center">
                    <Clock className="h-6 w-6 text-blue-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.scheduled}
                    </p>
                    <p className="text-sm text-gray-500">Scheduled</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-orange-50 rounded-lg flex items-center justify-center">
                    <PlayCircle className="h-6 w-6 text-orange-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.running}
                    </p>
                    <p className="text-sm text-gray-500">Running</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-green-50 rounded-lg flex items-center justify-center">
                    <CheckCircle2 className="h-6 w-6 text-green-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.published}
                    </p>
                    <p className="text-sm text-gray-500">Published</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Filters and Search */}
        {!campaignsLoading && (
          <FiltersSearch
            searchPlaceholder="Search campaigns by name or description..."
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            statusFilter={{
                options: [
                  { value: 'scheduled', label: 'Scheduled' },
                  { value: 'running', label: 'Running' },
                  { value: 'planning', label: 'Planning' },
                  { value: 'in review', label: 'In Review' },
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
                { value: 'discord', label: 'Discord' },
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
            description="Create your first campaign to organize and schedule your social media posts"
            action={{
              label: 'Campaign Plan',
              onClick: () => router.push(`/workspace/${workspaceId}/campaigns/create`),
              icon: Sparkles,
            }}
          />
        ) : (
          <div className="space-y-6">
            {filteredCampaigns.length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 ? "No campaigns match your filters" : "No campaigns yet"}
                description={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 
                  ? "Try adjusting your search or filters to find what you're looking for"
                  : "Create your first campaign to organize and schedule your social media posts"}
                action={searchQuery || statusFilter.length > 0 || platformFilter.length > 0 ? undefined : {
                  label: 'Create Campaign',
                  onClick: () => router.push(`/workspace/${workspaceId}/campaigns/create`),
                  icon: Sparkles,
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
                          const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
                          const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
              const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
                          const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
                          const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
                          const campaignPosts = getCampaignPosts(campaign.id)
                          const campaignStatus = getCampaignStatus(campaign, campaignPosts, false)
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
            <AlertDialogCancel className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80">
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
    </div>
  )
}

