'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { ArrowLeft, Calendar, Edit, FileText, Clock, CheckCircle2, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { UpdatePostDialog } from '@/components/forms/posts/update-post-form'
import { CreatePostDialog } from '@/components/forms/posts/create-post-form'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost } from '@/types/database'

export default function CampaignDetailsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  
  const campaign = campaigns.find(c => c.id === campaignId)
  const campaignPosts = scheduledPosts.filter(post => post.campaignId === campaignId)
  
  // Categorize posts
  const now = new Date()
  const upcomingPosts = campaignPosts.filter(post => post.scheduledFor > now)
    .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  const pastPosts = campaignPosts.filter(post => post.scheduledFor <= now)
    .sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime())

  const platformIcons: Record<string, string> = { x: '𝕏', linkedin: 'in', facebook: 'f', threads: '@' }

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

        {/* Campaign Settings */}
        {(campaign.settings.targetAudience || campaign.settings.contentTheme || campaign.settings.postingFrequency) && (
          <Card className="mb-6 border-gray-300 bg-white">
            <CardHeader>
              <CardTitle className="text-lg text-palette-navy">Campaign Settings</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
              {campaign.settings.postingFrequency && (
                <div>
                  <p className="text-xs font-medium text-gray-500 mb-1">Posting Frequency</p>
                  <p className="text-sm text-palette-navy capitalize">{campaign.settings.postingFrequency}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{upcomingPosts.length}</p>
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
                  <p className="text-2xl font-bold text-palette-navy">{pastPosts.length}</p>
                  <p className="text-sm text-gray-500">Published</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Create Post Button */}
        <div className="mb-6 flex justify-end">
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

        {/* Upcoming Posts */}
        {upcomingPosts.length > 0 && (
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-palette-navy mb-4 flex items-center gap-2">
              <Clock className="h-6 w-6 text-green-600" />
              Upcoming Posts
            </h2>
            <div className="space-y-3">
              {upcomingPosts.map((post) => (
                <Card 
                  key={post.id} 
                  className="border-gray-300 bg-white hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => handlePostClick(post)}
                >
                  <CardContent className="py-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-palette-navy">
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
                        </div>
                        <p className="text-palette-navy mb-3 line-clamp-2">{post.content.text}</p>
                        <div className="flex items-center gap-2">
                          {post.platforms.map((platform) => (
                            <Badge 
                              key={platform} 
                              variant="outline"
                              className="text-xs bg-white"
                            >
                              {platformIcons[platform]} {platform.charAt(0).toUpperCase() + platform.slice(1)}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Past Posts */}
        {pastPosts.length > 0 && (
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-palette-navy mb-4 flex items-center gap-2">
              <CheckCircle2 className="h-6 w-6 text-gray-600" />
              Published Posts
            </h2>
            <div className="space-y-3">
              {pastPosts.map((post) => (
                <Card 
                  key={post.id} 
                  className="border-gray-300 bg-gray-50 hover:shadow-md transition-shadow cursor-pointer opacity-75"
                  onClick={() => handlePostClick(post)}
                >
                  <CardContent className="py-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-gray-600">
                            <Calendar className="h-4 w-4" />
                            {post.scheduledFor.toLocaleDateString('en-US', { 
                              year: 'numeric', 
                              month: 'long', 
                              day: 'numeric' 
                            })}
                          </div>
                        </div>
                        <p className="text-gray-700 mb-3 line-clamp-2">{post.content.text}</p>
                        <div className="flex items-center gap-2">
                          {post.platforms.map((platform) => (
                            <Badge 
                              key={platform} 
                              variant="outline"
                              className="text-xs bg-white text-gray-600"
                            >
                              {platformIcons[platform]} {platform.charAt(0).toUpperCase() + platform.slice(1)}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {campaignPosts.length === 0 && (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <FileText className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">No posts yet</h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                Schedule your first post for this campaign to get started
              </p>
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

      {/* Update Post Dialog */}
      {selectedPost && (
        <UpdatePostDialog
          post={selectedPost}
          onSuccess={async () => {
            await refreshPosts()
            setSelectedPost(null)
          }}
          open={!!selectedPost}
          onOpenChange={(open) => !open && setSelectedPost(null)}
          trigger={<div />}
        />
      )}
    </div>
  )
}

