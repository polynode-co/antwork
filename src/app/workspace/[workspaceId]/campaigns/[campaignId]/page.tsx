'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowLeft, Calendar, CalendarDays, Repeat, Edit, FileText, Clock, CheckCircle2, Filter, AlertCircle, Archive } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { UpdatePostDialog } from '@/components/forms/posts/update-post-form'
import { CreatePostDialog } from '@/components/forms/posts/create-post-form'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost } from '@/types/database'

export default function CampaignDetailsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(null)
  const [activeFilter, setActiveFilter] = React.useState<'all' | 'scheduled' | 'draft' | 'published' | 'failed'>('all')
  
  const campaign = campaigns.find(c => c.id === campaignId)
  const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)
  
  const platformIcons: Record<string, string> = {
    x: '𝕏',
    linkedin: 'in',
    facebook: 'f',
    threads: '@'
  }
  
  // Reset local state when workspace changes
  React.useEffect(() => {
    setUpdateDialogOpen(false)
    setSelectedPost(null)
    setEditingPost(null)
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
                  className="bg-palette-gold/10 text-palette-navy border-palette-gold/20"
                >
                  {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-blue-50 rounded-lg flex items-center justify-center">
                  <FileText className="h-6 w-6 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.length}</p>
                  <p className="text-sm text-gray-500">Total Posts</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-green-50 rounded-lg flex items-center justify-center">
                  <Clock className="h-6 w-6 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}</p>
                  <p className="text-sm text-gray-500">Upcoming</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{campaignPosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}</p>
                  <p className="text-sm text-gray-500">Published</p>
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
          <CreatePostDialog
            campaignId={campaignId}
            campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
            onSuccess={refreshPosts}
            trigger={
              <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                <Calendar className="h-4 w-4 mr-2" />
                Schedule New Post
              </Button>
            }
          />
        </div>

        {/* Filtered Posts */}
        {filteredPosts.length > 0 ? (
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-palette-navy mb-4 flex items-center gap-2">
              {activeFilter === 'scheduled' && <Clock className="h-6 w-6 text-green-600" />}
              {activeFilter === 'draft' && <FileText className="h-6 w-6 text-blue-600" />}
              {activeFilter === 'published' && <CheckCircle2 className="h-6 w-6 text-gray-600" />}
              {activeFilter === 'failed' && <FileText className="h-6 w-6 text-red-600" />}
              {activeFilter === 'all' && <FileText className="h-6 w-6 text-palette-navy" />}
              {activeFilter === 'all' ? 'All Posts' : 
               activeFilter === 'scheduled' ? 'Scheduled Posts' :
               activeFilter === 'draft' ? 'Draft Posts' :
               activeFilter === 'published' ? 'Published Posts' :
               'Failed Posts'}
            </h2>
            <div className="space-y-3">
              {filteredPosts.map((post) => {
                const isPast = post.scheduledFor <= new Date() && post.status === 'scheduled'
                const isFailed = post.status === 'failed'
                const isDraft = post.status === 'draft'
                
                return (
                  <Card 
                    key={post.id} 
                    className={`border-gray-300 hover:shadow-md transition-shadow cursor-pointer ${
                      isPast ? 'bg-gray-50 opacity-75' : 
                      isFailed ? 'bg-red-50 border-red-200' :
                      isDraft ? 'bg-blue-50 border-blue-200' :
                      'bg-white'
                    }`}
                    onClick={() => handlePostClick(post)}
                  >
                    <CardContent className="py-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-3 mb-2">
                            <div className={`flex items-center gap-2 text-sm font-semibold ${
                              isPast ? 'text-gray-600' : 
                              isFailed ? 'text-red-600' :
                              isDraft ? 'text-blue-600' :
                              'text-palette-navy'
                            }`}>
                              <Calendar className="h-4 w-4" />
                              {post.scheduledFor.toLocaleDateString('en-US', { 
                                weekday: 'long', 
                                year: 'numeric', 
                                month: 'long', 
                                day: 'numeric' 
                              })}
                              <span className="text-gray-500">at</span>
                              {post.scheduledFor.toLocaleTimeString('en-US', { 
                                hour: '2-digit', 
                                minute: '2-digit' 
                              })}
                            </div>
                            <Badge 
                              variant={isFailed ? 'destructive' : isDraft ? 'secondary' : 'outline'}
                              className="text-xs"
                            >
                              {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
                            </Badge>
                          </div>
                          <p className={`mb-3 line-clamp-2 ${
                            isPast ? 'text-gray-700' : 
                            isFailed ? 'text-red-700' :
                            isDraft ? 'text-blue-700' :
                            'text-palette-navy'
                          }`}>
                            {post.content.text}
                          </p>
                          <div className="flex items-center gap-2">
                            {post.platforms.map((platform) => (
                              <Badge 
                                key={platform} 
                                variant="outline"
                                className={`text-xs bg-white ${
                                  isPast ? 'text-gray-600' : 
                                  isFailed ? 'text-red-600' :
                                  isDraft ? 'text-blue-600' :
                                  ''
                                }`}
                              >
                                {platformIcons[platform]} {platform.charAt(0).toUpperCase() + platform.slice(1)}
                              </Badge>
                            ))}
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
                <CreatePostDialog
                  campaignId={campaignId}
                  campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
                  onSuccess={refreshPosts}
                  trigger={
                    <Button className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy">
                      <Calendar className="h-4 w-4 mr-2" />
                      Schedule First Post
                    </Button>
                  }
                />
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
          onEdit={() => {
            setEditingPost(selectedPost)
            setSelectedPost(null)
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

      {/* Update Post Dialog */}
      {editingPost && (
        <UpdatePostDialog
          post={editingPost}
          onSuccess={async () => {
            await refreshPosts()
            setEditingPost(null)
          }}
          open={!!editingPost}
          onOpenChange={(open) => !open && setEditingPost(null)}
          trigger={<div />}
        />
      )}
    </div>
  )
}

