"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter } from 'next/navigation'
import { Plus, Megaphone, Calendar, CalendarDays, Repeat, FileText, Sparkles, ChevronDown, ChevronUp, PlayCircle, Clock, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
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
import { CreateCampaignModal } from '@/components/forms/campaigns/create-campaign-modal'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { FiltersSearch } from '@/components/ui/filters-search'
import { ScheduledPost } from '@/types/database'


export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshData } = useWorkspace()
  const { user } = useAuth()
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedCampaign, setSelectedCampaign] = React.useState<Campaign | null>(null)
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  
  // Modal state
  const [createModalOpen, setCreateModalOpen] = React.useState(false)
  
  // Track which campaigns have expanded upcoming posts
  const [expandedCampaigns, setExpandedCampaigns] = React.useState<Set<string>>(new Set())
  
  // Selected post for preview
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  
  // Filter state
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  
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

  // Get draft posts count for a campaign
  const getDraftPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId && post.status === 'draft').length
  }

  // Get upcoming posts for a campaign (next 3)
  const getUpcomingPosts = (campaignId: string) => {
    const now = new Date()
    return scheduledPosts
      .filter(post => post.campaignId === campaignId && post.scheduledFor > now)
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
      .slice(0, 3)
  }

  // Get workspace-specific campaigns
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  
  // Filter campaigns
  const getFilteredCampaigns = () => {
    return workspaceCampaigns.filter(campaign => {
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
      
      return true
    })
  }
  
  const filteredCampaigns = getFilteredCampaigns()
  
  // Calculate campaign status based on dates
  const getCampaignStatus = (campaign: Campaign): { status: string; label: string; color: string } => {
    const now = new Date()
    
    // If campaign is manually paused, show paused
    if (campaign.status === 'paused') {
      return { status: 'paused', label: 'Paused', color: 'bg-gray-100 text-gray-700' }
    }
    
    // Calculate based on dates if available
    if (campaign.startDate && campaign.endDate) {
      const startDate = new Date(campaign.startDate)
      const endDate = new Date(campaign.endDate)
      
      if (now < startDate) {
        return { status: 'scheduled', label: 'Scheduled', color: 'bg-blue-100 text-blue-700' }
      } else if (now >= startDate && now <= endDate) {
        return { status: 'running', label: 'Running', color: 'bg-green-100 text-green-700' }
      } else if (now > endDate) {
        return { status: 'finished', label: 'Finished', color: 'bg-gray-100 text-gray-700' }
      }
    }
    
    // Fallback to stored status with better labels
    const statusMap: Record<string, { label: string; color: string }> = {
      'draft': { label: 'Scheduled', color: 'bg-blue-100 text-blue-700' },
      'active': { label: 'Running', color: 'bg-green-100 text-green-700' },
      'completed': { label: 'Finished', color: 'bg-gray-100 text-gray-700' },
      'paused': { label: 'Paused', color: 'bg-gray-100 text-gray-700' }
    }
    
    const mapped = statusMap[campaign.status] || { label: 'Draft', color: 'bg-gray-100 text-gray-700' }
    return { status: campaign.status, label: mapped.label, color: mapped.color }
  }

  // Calculate stats for scorecards
  const campaignStats = {
    total: workspaceCampaigns.length,
    running: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'running').length,
    scheduled: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'scheduled').length,
    finished: workspaceCampaigns.filter(c => getCampaignStatus(c).status === 'finished').length,
    totalPosts: workspaceCampaigns.reduce((sum, c) => sum + getCampaignPostsCount(c.id), 0),
  }

  const handleCampaignUpdated = async () => {
    await refreshData()
    setUpdateDialogOpen(false)
    setSelectedCampaign(null)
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
        <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="p-1.5 sm:p-2 rounded-lg bg-palette-navy/5">
              <Megaphone className="w-6 h-6 sm:w-8 sm:h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-palette-navy tracking-tight">Campaigns</h1>
              <p className="text-palette-navy/60 text-sm sm:text-base md:text-lg">
                Organize and manage your social media campaigns
              </p>
            </div>
          </div>
          <Button
            onClick={() => setCreateModalOpen(true)}
            className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold text-sm sm:text-base w-full sm:w-auto"
          >
            <Plus className="h-4 w-4 mr-2" />
            <span className="hidden sm:inline">Create Campaign</span>
            <span className="sm:hidden">Create</span>
          </Button>
        </div>

        {/* Stats Overview */}
        {!campaignsLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                    <Megaphone className="h-6 w-6 text-palette-navy" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.total}
                    </p>
                    <p className="text-sm text-gray-500">Total</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-green-50 rounded-lg flex items-center justify-center">
                    <PlayCircle className="h-6 w-6 text-green-600" />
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
                  <div className="w-12 h-12 bg-gray-50 rounded-lg flex items-center justify-center">
                    <CheckCircle2 className="h-6 w-6 text-gray-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.finished}
                    </p>
                    <p className="text-sm text-gray-500">Finished</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 bg-white">
              <CardContent className="pt-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-purple-50 rounded-lg flex items-center justify-center">
                    <FileText className="h-6 w-6 text-purple-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-palette-navy">
                      {campaignStats.totalPosts}
                    </p>
                    <p className="text-sm text-gray-500">Total Posts</p>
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
            customFilters={[
              {
                label: 'Status',
                options: [
                  { value: 'scheduled', label: 'Scheduled' },
                  { value: 'running', label: 'Running' },
                  { value: 'finished', label: 'Finished' },
                  { value: 'paused', label: 'Paused' },
                ],
                selected: statusFilter,
                onSelectionChange: setStatusFilter,
              },
            ]}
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
              label: 'Create Campaign',
              onClick: () => setCreateModalOpen(true),
              icon: Plus,
            }}
          />
        ) : (
          <div className="space-y-6">
            {filteredCampaigns.length === 0 ? (
              <EmptyState
                icon={Megaphone}
                title={searchQuery || statusFilter.length > 0 ? "No campaigns match your filters" : "No campaigns yet"}
                description={searchQuery || statusFilter.length > 0 
                  ? "Try adjusting your search or filters to find what you're looking for"
                  : "Create your first campaign to organize and schedule your social media posts"}
                action={searchQuery || statusFilter.length > 0 ? undefined : {
                  label: 'Create Campaign',
                  onClick: () => setCreateModalOpen(true),
                  icon: Plus,
                }}
              />
            ) : (
              filteredCampaigns.map((campaign) => {
              const postsCount = getCampaignPostsCount(campaign.id)
              const draftCount = getDraftPostsCount(campaign.id)
              const upcomingPosts = getUpcomingPosts(campaign.id)
              const platformIcons: Record<string, string> = { x: 'X', linkedin: 'in', facebook: 'f', threads: '@' }
              const isExpanded = expandedCampaigns.has(campaign.id)
              const campaignStatus = getCampaignStatus(campaign)
              
              return (
                <Card 
                  key={campaign.id} 
                  className="border-gray-300 bg-white hover:shadow-lg hover:-translate-y-1 cursor-pointer transition-all duration-200 group overflow-hidden relative"
                  onClick={(e) => {
                    // Only toggle posts if clicking on the card (not on title or buttons)
                    if ((e.target as HTMLElement).closest('button')) return
                    if ((e.target as HTMLElement).closest('a')) return
                    if ((e.target as HTMLElement).tagName === 'H3') return
                    toggleCampaignPosts(campaign.id)
                  }}
                >
                  <CardContent className="py-3 px-3 sm:px-4">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full">
                      {/* Icon */}
                      <div className="relative flex-shrink-0">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-palette-gold/20 via-blue-400/20 to-purple-400/20 rounded-lg flex items-center justify-center border border-gray-200">
                          <Megaphone className="h-4 w-4 sm:h-5 sm:w-5 text-palette-navy" />
                        </div>
                      </div>

                      {/* Campaign Name - Clickable for navigation */}
                      <div className="flex-1 min-w-0 flex-grow sm:flex-grow-0">
                        <h3 
                          onClick={(e) => {
                            e.stopPropagation()
                            router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                          }}
                          className="text-sm sm:text-base font-bold inline-block text-gray-900 hover:text-blue-600 hover:underline cursor-pointer transition-all max-w-full truncate"
                        >
                          {campaign.name}
                        </h3>
                        {campaign.description && (
                          <p className="text-xs text-gray-500 truncate mt-0.5 hidden sm:block">
                            {campaign.description}
                          </p>
                        )}
                      </div>

                      {/* Status Chip */}
                      <div className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-xs font-medium shrink-0 ${campaignStatus.color}`}>
                        {campaignStatus.label}
                      </div>

                      {/* Date Range Chip */}
                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 shrink-0 hidden md:flex">
                        <CalendarDays className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                        <span className="whitespace-nowrap">
                          {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                          {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                        </span>
                      </div>

                      {/* Frequency Chip */}
                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-green-50 text-xs text-gray-700 shrink-0 hidden lg:flex">
                        <Repeat className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-600" />
                        <span className="whitespace-nowrap">{campaign.postFrequency?.replace('-', ' ') || 'N/A'}</span>
                      </div>

                      {/* Posts Count Chip */}
                      <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-gray-100 text-xs text-gray-700 shrink-0">
                        <Calendar className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-gray-600" />
                        <span>{postsCount}</span>
                      </div>

                      {/* Draft Count Chip */}
                      {draftCount > 0 && (
                        <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-orange-100 text-orange-700 text-xs font-medium shrink-0">
                          <Sparkles className="h-3 w-3" />
                          <span>{draftCount}</span>
                        </div>
                      )}

                      {/* Upcoming Posts - Collapsible Chip */}
                      {upcomingPosts.length > 0 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleCampaignPosts(campaign.id)
                          }}
                          className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-blue-50 text-xs text-gray-700 hover:bg-blue-100 transition-colors shrink-0"
                        >
                          <FileText className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-600" />
                          <span>{upcomingPosts.length}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-gray-600" />
                          ) : (
                            <ChevronDown className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-gray-600" />
                          )}
                        </button>
                      )}

                      {/* Action Buttons */}
                      {draftCount > 0 && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/review`)
                            }}
                            className="flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-orange-500 hover:bg-orange-600 text-white text-xs font-medium transition-colors"
                            title="Review drafts"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span className="hidden sm:inline">Review</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Expanded Upcoming Posts - Below the row */}
                    {isExpanded && upcomingPosts.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-gray-200">
                        <div className="space-y-1.5">
                          {upcomingPosts.map((post) => (
                            <div 
                              key={post.id}
                              onClick={(e) => {
                                e.stopPropagation()
                                setSelectedPost(post)
                              }}
                              className="flex items-center justify-between bg-gray-50 rounded-md p-2 text-xs border border-gray-200 hover:border-palette-gold/30 hover:shadow-md hover:-translate-y-0.5 cursor-pointer transition-all duration-200"
                            >
                              <div className="flex items-center gap-2 flex-1 min-w-0">
                                <Calendar className="h-3 w-3 text-blue-500 shrink-0" />
                                <span className="font-medium text-gray-700">
                                  {post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                  {' '}
                                  {post.scheduledFor.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <span className="text-gray-500 truncate ml-2">
                                  {post.content.text}
                                </span>
                              </div>
                              <div className="flex gap-0.5 shrink-0 ml-2">
                                {post.platforms.map((platform) => (
                                  <span 
                                    key={platform} 
                                    className="text-[9px] bg-white px-1 py-0.5 rounded border border-gray-300 font-semibold text-gray-700"
                                  >
                                    {platformIcons[platform]}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
                )
              })
            )}
          </div>
        )}
      </div>

      {/* Update Campaign Dialog */}
      {selectedCampaign && (
        <UpdateCampaignDialog
          campaign={selectedCampaign}
          onSuccess={handleCampaignUpdated}
          open={updateDialogOpen}
          onOpenChange={(open) => {
            setUpdateDialogOpen(open)
            if (!open) {
              setSelectedCampaign(null)
            }
          }}
          trigger={<div />}
        />
      )}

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
      {/* Create Campaign Modal */}
      <CreateCampaignModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        workspaceId={workspaceId}
      />
      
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

