"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter } from 'next/navigation'
import { Plus, Megaphone, Edit, Trash2, Calendar, CalendarDays, Repeat, FileText, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CreateCampaignDialog } from '@/components/forms/campaigns/create-campaign-form'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { DatabaseService } from '@/services/database-service'
import { toast } from 'sonner'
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

export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshData } = useWorkspace()
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedCampaign, setSelectedCampaign] = React.useState<Campaign | null>(null)
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)

  // Get posts count for each campaign
  const getCampaignPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId).length
  }

  // Get upcoming posts for a campaign (next 3)
  const getUpcomingPosts = (campaignId: string) => {
    const now = new Date()
    return scheduledPosts
      .filter(post => post.campaignId === campaignId && post.scheduledFor > now)
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
      .slice(0, 3)
  }

  const handleCampaignCreated = async () => {
    await refreshData()
  }

  const handleCampaignUpdated = async () => {
    await refreshData()
    setUpdateDialogOpen(false)
    setSelectedCampaign(null)
  }

  const handleDeleteCampaign = async () => {
    if (!deletingCampaign) return

    try {
      // Delete all posts associated with the campaign
      const posts = await DatabaseService.getScheduledPostsByCampaign(deletingCampaign.id)
      
      // Delete each post
      for (const post of posts) {
        await DatabaseService.deleteScheduledPost(post.id)
      }

      // Delete the campaign
      await DatabaseService.deleteCampaign(deletingCampaign.id)

      await refreshData()
      setDeletingCampaign(null)
      toast.success("Campaign and all associated posts deleted successfully!")
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error("Failed to delete campaign")
    }
  }

  const handleEditClick = (campaign: Campaign) => {
    setSelectedCampaign(campaign)
    setUpdateDialogOpen(true)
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
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <Megaphone className="w-8 h-8 text-palette-navy" />
              </div>
              <div>
                <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Campaigns</h1>
                <p className="text-palette-navy/60 text-lg">
                  Organize and manage your social media campaigns
                </p>
              </div>
            </div>
            <CreateCampaignDialog
              workspaceId={currentWorkspace.id}
              onSuccess={handleCampaignCreated}
              trigger={
                <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                  <Plus className="h-4 w-4 mr-2" />
                  Create Campaign
                </Button>
              }
            />
          </div>
        </div>

        {/* Campaigns Grid */}
        {campaignsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : campaigns.length === 0 ? (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <Megaphone className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">No campaigns yet</h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                Create your first campaign to start organizing your social media content
              </p>
              <CreateCampaignDialog
                workspaceId={currentWorkspace.id}
                onSuccess={handleCampaignCreated}
                trigger={
                  <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                    <Plus className="h-4 w-4 mr-2" />
                    Create Your First Campaign
                  </Button>
                }
              />
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {campaigns.map((campaign) => {
              const postsCount = getCampaignPostsCount(campaign.id)
              const upcomingPosts = getUpcomingPosts(campaign.id)
              const platformIcons: Record<string, string> = { x: '𝕏', linkedin: 'in', facebook: 'f', threads: '@' }
              
              return (
                <Card 
                  key={campaign.id} 
                  className="border-gray-300 bg-white hover:shadow-lg transition-all duration-200 cursor-pointer group"
                  onClick={(e) => {
                    // Don't navigate if clicking on action buttons
                    if ((e.target as HTMLElement).closest('button')) return
                    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                  }}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-12 h-12 bg-gradient-to-br from-palette-gold/20 to-palette-blue/20 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                          <Megaphone className="h-6 w-6 text-palette-navy" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <CardTitle className="text-lg truncate text-palette-navy group-hover:text-palette-blue transition-colors">
                            {campaign.name}
                          </CardTitle>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge 
                              variant="secondary" 
                              className="text-xs bg-palette-gold/10 text-palette-navy border-palette-gold/20"
                            >
                              {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                            </Badge>
                            <span className="text-xs text-gray-500 flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {postsCount} {postsCount === 1 ? 'post' : 'posts'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {campaign.description && (
                      <p className="text-sm text-palette-navy/70 line-clamp-2 leading-relaxed">
                        {campaign.description}
                      </p>
                    )}

                    {/* Campaign Details */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs text-gray-600">
                        <CalendarDays className="h-3.5 w-3.5 text-blue-500" />
                        <span>
                          {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No start date'} - 
                          {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No end date'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-600">
                        <Repeat className="h-3.5 w-3.5 text-green-500" />
                        <span>Posts {campaign.postFrequency?.replace('-', ' ')}</span>
                      </div>
                    </div>

                    {/* Upcoming Posts Preview */}
                    {upcomingPosts.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <FileText className="h-3.5 w-3.5 text-palette-blue" />
                          <span className="text-xs font-medium text-palette-navy">Upcoming Posts</span>
                        </div>
                        <div className="space-y-1.5">
                          {upcomingPosts.map((post) => (
                            <div 
                              key={post.id}
                              className="bg-palette-cream/50 rounded-lg p-2 text-xs border border-gray-200"
                            >
                              <div className="flex items-center justify-between mb-1">
                                <span className="font-medium text-palette-navy">
                                  {post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                  {' '}
                                  {post.scheduledFor.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <div className="flex gap-0.5">
                                  {post.platforms.map((platform) => (
                                    <span 
                                      key={platform} 
                                      className="text-[10px] bg-white px-1 py-0.5 rounded border border-gray-200"
                                    >
                                      {platformIcons[platform]}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <p className="text-gray-600 line-clamp-1">{post.content.text}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-50 rounded-lg p-3 text-center">
                        <Calendar className="h-5 w-5 text-gray-400 mx-auto mb-1" />
                        <p className="text-xs text-gray-500">No upcoming posts</p>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2 pt-2 border-t border-gray-100">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                        }}
                        className="flex-1 text-palette-navy hover:bg-palette-gold/10 hover:text-palette-navy font-medium"
                      >
                        View Details
                        <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleEditClick(campaign)
                        }}
                        className="border-gray-300 hover:bg-black/5"
                      >
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeletingCampaign({ id: campaign.id, name: campaign.name })
                        }}
                        className="border-red-300 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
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
    </div>
  )
}

