'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowLeft, Calendar, CalendarDays, Repeat, Edit, FileText, Clock, CheckCircle2, Filter, AlertCircle, Archive, Twitter, Linkedin, Facebook, AtSign } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, Campaign } from '@/types/database'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { renderBoldText } from '@/lib/utils'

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

export default function CampaignDetailsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [activeFilter, setActiveFilter] = React.useState<'all' | 'scheduled' | 'draft' | 'published' | 'failed'>('all')
  
  const campaign = campaigns.find(c => c.id === campaignId)
  const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)
  
  const platformConfig: Record<string, { icon: React.ElementType; color: string; bgColor: string; name: string }> = {
    x: { icon: Twitter, color: 'text-white', bgColor: 'bg-black', name: 'X' },
    linkedin: { icon: Linkedin, color: 'text-white', bgColor: 'bg-[#0A66C2]', name: 'LinkedIn' },
    facebook: { icon: Facebook, color: 'text-white', bgColor: 'bg-[#1877F2]', name: 'Facebook' },
    threads: { icon: AtSign, color: 'text-white', bgColor: 'bg-black', name: 'Threads' }
  }
  
  // Reset local state when workspace changes
  React.useEffect(() => {
    setUpdateDialogOpen(false)
    setSelectedPost(null)
    setActiveFilter('all')
  }, [workspaceId])
  
  // Filter posts based on active filter
  const getFilteredPosts = () => {
    const now = new Date()
    
    switch (activeFilter) {
      case 'scheduled':
        return campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > now)
          .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
      case 'draft':
        return campaignPosts.filter(post => post.status === 'draft')
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      case 'published':
        return campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= now && post.status === 'scheduled'))
          .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
      case 'failed':
        return campaignPosts.filter(post => post.status === 'failed')
          .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
      default:
        return campaignPosts.sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())
    }
  }

  const filteredPosts = getFilteredPosts()

  if (!campaign || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  const handlePostClick = (post: ScheduledPost) => {
    setSelectedPost(post)
  }

  const campaignStatus = getCampaignStatus(campaign)

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header with Back Button */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaigns
          </Button>

          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h1 className="text-4xl font-bold text-palette-navy">{campaign.name}</h1>
                <Badge 
                  variant="secondary" 
                  className={`${campaignStatus.color} border-gray-200`}
                >
                  {campaignStatus.label}
                </Badge>
              </div>
              {campaign.description && (
                <p className="text-lg text-palette-navy/70">{campaign.description}</p>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => setUpdateDialogOpen(true)}
              className="border-gray-300 bg-white hover:bg-black/5"
            >
              <Edit className="h-4 w-4 mr-2" />
              Edit Campaign
            </Button>
          </div>
        </div>

        {/* Campaign Details */}
        <Card className="mb-6 border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy">Campaign Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-blue-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <CalendarDays className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Start Date</p>
                <p className="text-sm text-palette-navy">
                  {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : 'Not set'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-orange-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <Calendar className="h-4 w-4 text-orange-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">End Date</p>
                <p className="text-sm text-palette-navy">
                  {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { 
                    weekday: 'long', 
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  }) : 'Not set'}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-green-50 rounded-lg flex items-center justify-center flex-shrink-0">
                <Repeat className="h-4 w-4 text-green-600" />
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Post Frequency</p>
                <p className="text-sm text-palette-navy capitalize">
                  {campaign.postFrequency?.replace('-', ' ') || 'Not set'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Campaign Settings */}
        {(campaign.settings.targetAudience || campaign.settings.contentTheme) && (
          <Card className="mb-6 border-gray-300 bg-white">
            <CardHeader>
              <CardTitle className="text-lg text-palette-navy">Campaign Settings</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {campaign.settings.targetAudience && (
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-1">Target Audience</p>
                  <p className="text-sm text-palette-navy">{campaign.settings.targetAudience}</p>
                </div>
              )}
              {campaign.settings.contentTheme && (
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-1">Content Theme</p>
                  <p className="text-sm text-palette-navy">{campaign.settings.contentTheme}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                  <FileText className="h-6 w-6 text-palette-navy" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.length}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'draft').length}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'failed').length}</p>
                  <p className="text-sm text-gray-500">Failed</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Create Post Button and Filter */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-gray-500" />
            <div className="flex gap-2">
              {[
                { key: 'all', label: 'All Posts', icon: FileText, count: campaignPosts.length },
                { key: 'scheduled', label: 'Scheduled', icon: Clock, count: campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length },
                { key: 'draft', label: 'Drafts', icon: Archive, count: campaignPosts.filter(post => post.status === 'draft').length },
                { key: 'published', label: 'Published', icon: CheckCircle2, count: campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length },
                { key: 'failed', label: 'Failed', icon: AlertCircle, count: campaignPosts.filter(post => post.status === 'failed').length }
              ].map((filter) => {
                const IconComponent = filter.icon
                return (
                  <Button
                    key={filter.key}
                    variant={activeFilter === filter.key ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setActiveFilter(filter.key as 'all' | 'scheduled' | 'draft' | 'published' | 'failed')}
                    className={activeFilter === filter.key 
                      ? 'bg-palette-gold hover:bg-palette-gold/90 text-palette-navy' 
                      : 'border-gray-300 bg-white hover:bg-gray-50'
                    }
                  >
                    <IconComponent className="h-4 w-4 mr-2" />
                    {filter.label}
                    {filter.count > 0 && (
                      <Badge variant="secondary" className="ml-2 text-xs">
                        {filter.count}
                      </Badge>
                    )}
                  </Button>
                )
              })}
            </div>
          </div>
          <div className="flex gap-2">
            {campaignPosts.filter(post => post.status === 'draft').length > 0 && (
              <Button 
                className="bg-palette-navy hover:bg-palette-navy/90 text-white"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)}
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Review & Approve Drafts
              </Button>
            )}
            <Button 
              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
              onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
            >
              <Calendar className="h-4 w-4 mr-2" />
              Schedule New Post
            </Button>
          </div>
        </div>

        {/* Filtered Posts */}
        {filteredPosts.length > 0 ? (
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-palette-navy mb-4 flex items-center gap-2">
              {activeFilter === 'scheduled' && <Clock className={`h-6 w-6 ${POST_STATUS_COLORS.scheduled.icon}`} />}
              {activeFilter === 'draft' && <FileText className={`h-6 w-6 ${POST_STATUS_COLORS.draft.icon}`} />}
              {activeFilter === 'published' && <CheckCircle2 className={`h-6 w-6 ${POST_STATUS_COLORS.published.icon}`} />}
              {activeFilter === 'failed' && <AlertCircle className={`h-6 w-6 ${POST_STATUS_COLORS.failed.icon}`} />}
              {activeFilter === 'all' && <FileText className="h-6 w-6 text-palette-navy" />}
              {activeFilter === 'all' ? 'All Posts' : 
               activeFilter === 'scheduled' ? 'Scheduled Posts' :
               activeFilter === 'draft' ? 'Draft Posts' :
               activeFilter === 'published' ? 'Published Posts' :
               'Failed Posts'}
            </h2>
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                
                return (
                  <Card 
                    key={post.id} 
                    className="border-gray-300 hover:shadow-md transition-shadow cursor-pointer bg-white"
                    onClick={() => handlePostClick(post)}
                  >
                    <CardContent className="py-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 mb-2 flex-wrap">
                            <div className="text-sm text-gray-600">
                              {post.scheduledFor.toLocaleDateString('en-US', { 
                                month: 'short', 
                                day: 'numeric'
                              })}
                              {' '}
                              {post.scheduledFor.toLocaleTimeString('en-US', { 
                                hour: '2-digit', 
                                minute: '2-digit' 
                              })}
                            </div>
                            {post.status === 'scheduled' && post.scheduledFor > new Date() && (
                              <Badge className={`text-xs ${POST_STATUS_COLORS.scheduled.full} hover:${POST_STATUS_COLORS.scheduled.bg}`}>
                                <Clock className="h-3 w-3 mr-1" />
                                Scheduled
                              </Badge>
                            )}
                            {post.status === 'published' && (
                              <Badge className={`text-xs ${POST_STATUS_COLORS.published.full} hover:${POST_STATUS_COLORS.published.bg}`}>
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Published
                              </Badge>
                            )}
                            {post.status === 'draft' && (
                              <Badge className={`text-xs ${POST_STATUS_COLORS.draft.full} hover:${POST_STATUS_COLORS.draft.bg}`}>
                                <FileText className="h-3 w-3 mr-1" />
                                Draft
                              </Badge>
                            )}
                            {post.status === 'failed' && (
                              <Badge className={`text-xs ${POST_STATUS_COLORS.failed.full} hover:${POST_STATUS_COLORS.failed.bg}`}>
                                <AlertCircle className="h-3 w-3 mr-1" />
                                Failed
                              </Badge>
                            )}
                            {post.scheduledFor <= new Date() && post.status === 'scheduled' && (
                              <Badge className={`text-xs ${POST_STATUS_COLORS.published.full} hover:${POST_STATUS_COLORS.published.bg}`}>
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Published
                              </Badge>
                            )}
                          </div>
                          <p className="mb-3 line-clamp-2 text-palette-navy">
                            {renderBoldText(post.content.text)}
                          </p>
                          <div className="flex items-center gap-2">
                            {post.platforms.map((platform) => {
                              const config = platformConfig[platform]
                              if (!config) return null
                              const Icon = config.icon
                              return (
                                <div
                                  key={platform}
                                  className={`w-7 h-7 rounded-md flex items-center justify-center ${config.bgColor} ${config.color}`}
                                  title={config.name}
                                >
                                  <Icon className="h-4 w-4" />
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </div>
        ) : (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <FileText className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                {activeFilter === 'all' ? 'No posts yet' :
                 activeFilter === 'scheduled' ? 'No scheduled posts' :
                 activeFilter === 'draft' ? 'No draft posts' :
                 activeFilter === 'published' ? 'No published posts' :
                 'No failed posts'}
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                {activeFilter === 'all' ? 'Schedule your first post for this campaign to get started' :
                 activeFilter === 'scheduled' ? 'Create scheduled posts to see them here' :
                 activeFilter === 'draft' ? 'Create draft posts to see them here' :
                 activeFilter === 'published' ? 'Published posts will appear here' :
                 'Failed posts will appear here if any occur'}
              </p>
              {activeFilter === 'all' && (
                <Button 
                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                  onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
                >
                  <Calendar className="h-4 w-4 mr-2" />
                  Schedule First Post
                </Button>
              )}
            </CardContent>
          </Card>
        )}

      </div>

      {/* Update Campaign Dialog */}
      <UpdateCampaignDialog
        campaign={campaign}
        onSuccess={() => {
          setUpdateDialogOpen(false)
        }}
        open={updateDialogOpen}
        onOpenChange={setUpdateDialogOpen}
        trigger={<div />}
      />

      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={campaign}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={async () => {
            try {
              const response = await fetch('/api/posts/delete', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ postId: selectedPost.id, userId: user?.uid })
              })
              
              if (response.ok) {
                await refreshPosts()
                setSelectedPost(null)
                toast.success('Post deleted successfully')
              } else {
                toast.error('Failed to delete post')
              }
            } catch (error) {
              console.error('Error deleting post:', error)
              toast.error('Failed to delete post')
            }
          }}
        />
      )}
    </div>
  )
}

