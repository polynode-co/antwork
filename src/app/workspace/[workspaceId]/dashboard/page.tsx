'use client'

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { UserInvitationsBanner } from '@/components/workspace/user-invitations-banner'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { 
  Calendar, 
  CalendarDays,
  Repeat,
  Megaphone, 
  TrendingUp, 
  Clock,
  CheckCircle,
  AlertCircle,
  BarChart3,
  Share2
} from 'lucide-react'

export default function WorkspaceDashboard() {
  const { 
    campaigns, 
    scheduledPosts, 
    currentWorkspace
  } = useWorkspace()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  
  // Get workspace-specific data
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Calculate workspace metrics
  const totalCampaigns = workspaceCampaigns.length
  const totalPosts = workspacePosts.length

  // Get posts by status
  const publishedPosts = workspacePosts.filter(post => post.status === 'published').length
  const scheduledPostsCount = workspacePosts.filter(post => post.status === 'scheduled').length
  const draftPosts = workspacePosts.filter(post => post.status === 'draft').length

  // Get upcoming posts (next 7 days)
  const now = new Date()
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  const upcomingPosts = workspacePosts.filter(post => 
    post.scheduledFor > now && post.scheduledFor <= nextWeek
  ).length

  // Get recent activity (posts created in last 7 days)
  const recentActivity = workspacePosts.filter(post => {
    const createdAt = new Date(post.createdAt)
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
    return createdAt >= weekAgo
  }).length

  // Get social accounts connected for this workspace
  const accounts = currentWorkspace?.settings?.selectedSocialAccounts || {}
  const connectedSocials = Object.values(accounts).reduce((sum, accts) => {
    return sum + (Array.isArray(accts) ? accts.length : 0)
  }, 0)

  // Get icon from name
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }

  // Get posts by campaign
  const getPostsByCampaign = (campaignId: string) => {
    return workspacePosts.filter(p => p.campaignId === campaignId)
  }

  if (!currentWorkspace) return null

  return (
    <div className="flex-1 overflow-auto p-6 bg-sidebar relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Top right circle */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-gradient-to-br from-blue-100/30 to-purple-100/30 rounded-full blur-3xl" />
        {/* Bottom left circle */}
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-orange-100/20 to-pink-100/20 rounded-full blur-3xl" />
        {/* Middle circle */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-green-100/20 to-blue-100/20 rounded-full blur-3xl" />
        
        {/* Decorative shapes */}
        <div className="absolute top-20 right-1/4 w-4 h-4 bg-blue-400/20 rounded-full animate-pulse" />
        <div className="absolute top-40 left-1/4 w-3 h-3 bg-purple-400/20 rounded-full animate-pulse delay-75" />
        <div className="absolute bottom-40 right-1/3 w-5 h-5 bg-orange-400/20 rounded-full animate-pulse delay-150" />
        <div className="absolute top-60 right-1/2 w-2 h-2 bg-green-400/20 rounded-full animate-pulse delay-300" />
        
        {/* Decorative lines */}
        <svg className="absolute top-0 left-0 w-full h-full opacity-10" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gradient1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <path d="M 0 200 Q 400 100 800 200 T 1600 200" stroke="url(#gradient1)" strokeWidth="2" fill="none" />
          <path d="M 0 400 Q 400 300 800 400 T 1600 400" stroke="url(#gradient1)" strokeWidth="2" fill="none" />
        </svg>
      </div>

            <div className="max-w-7xl mx-auto space-y-6 relative z-10">
              {/* Decorative Header */}
              <div className="relative">
                <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 via-purple-500/5 to-pink-500/5 rounded-2xl blur-xl" />
                <div className="relative bg-transparent backdrop-blur-0 border-transparent rounded-2xl p-8 shadow-none">
                  <div className="flex items-center gap-4">
                    <div className="relative">
                      <div className="absolute inset-0 bg-gradient-to-br from-blue-500 to-purple-600 rounded-2xl blur-md opacity-30" />
                      <Avatar className="w-16 h-16 relative border-2 border-white shadow-lg">
                        {currentWorkspace.logoUrl ? (
                          <AvatarImage 
                            src={currentWorkspace.logoUrl} 
                            alt={`${currentWorkspace.name} logo`}
                            className="object-cover"
                          />
                        ) : null}
                        <AvatarFallback className="bg-gradient-to-br from-blue-500 to-purple-600 text-white font-bold text-2xl">
                          {getIcon(currentWorkspace.name)}
                        </AvatarFallback>
                      </Avatar>
                    </div>
                    <div>
                      <h1 className="text-3xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                        {currentWorkspace.name}
                      </h1>
                      <p className="text-gray-600 mt-1">Dashboard Overview</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Overview Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-gray-600">Social Accounts</CardTitle>
                    <Share2 className="h-4 w-4 text-gray-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-gray-900">{connectedSocials}</div>
                    <p className="text-xs text-gray-500">Connected accounts</p>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-gray-600">Campaigns</CardTitle>
                    <Megaphone className="h-4 w-4 text-gray-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-gray-900">{totalCampaigns}</div>
                    <p className="text-xs text-gray-500">Active campaigns</p>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300 hover:-translate-y-1">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-gray-600">Scheduled Posts</CardTitle>
                    <BarChart3 className="h-4 w-4 text-gray-600" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold text-gray-900">{totalPosts}</div>
                    <p className="text-xs text-gray-500">All posts</p>
                  </CardContent>
                </Card>
              </div>

              {/* Activity Overview */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">Post Status</CardTitle>
                    <CardDescription>Current status of all posts</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4 text-green-600" />
                        <span className="text-sm text-gray-600">Published</span>
                      </div>
                      <Badge variant="secondary" className="bg-green-100 text-green-800">
                        {publishedPosts}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-blue-600" />
                        <span className="text-sm text-gray-600">Scheduled</span>
                      </div>
                      <Badge variant="secondary" className="bg-blue-100 text-blue-800">
                        {scheduledPostsCount}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-yellow-600" />
                        <span className="text-sm text-gray-600">Drafts</span>
                      </div>
                      <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                        {draftPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">Recent Activity</CardTitle>
                    <CardDescription>Activity in the last 7 days</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-purple-600" />
                        <span className="text-sm text-gray-600">Posts Created</span>
                      </div>
                      <Badge variant="secondary" className="bg-purple-100 text-purple-800">
                        {recentActivity}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-orange-600" />
                        <span className="text-sm text-gray-600">Upcoming Posts</span>
                      </div>
                      <Badge variant="secondary" className="bg-orange-100 text-orange-800">
                        {upcomingPosts}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>

                {/* Workspace Invitations Card */}
                <Card className="bg-white border-gray-300 hover:shadow-lg transition-all duration-300">
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold text-gray-900">Pending Actions</CardTitle>
                    <CardDescription>Workspace invitations & tasks</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <UserInvitationsBanner />
                  </CardContent>
                </Card>
              </div>

              {/* Campaigns Overview */}
              <div>
                <div className="mb-4">
                  <h2 className="text-lg font-semibold text-gray-900">Campaigns Overview</h2>
                  <p className="text-sm text-gray-500">Recent campaigns in this workspace</p>
                </div>
                {workspaceCampaigns.length === 0 ? (
                    <div className="text-center py-8 text-gray-500">
                      <Megaphone className="h-12 w-12 mx-auto mb-4 text-gray-300" />
                      <p>No campaigns yet. Create your first campaign to get started.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {workspaceCampaigns.slice(0, 6).map((campaign) => {
                        const campaignPosts = getPostsByCampaign(campaign.id)
                        
                        return (
                          <Link
                            key={campaign.id}
                            href={`/workspace/${workspaceId}/campaigns/${campaign.id}`}
                            className="block"
                            aria-label={`Open campaign ${campaign.name}`}
                          >
                            <Card 
                              className="bg-gray-50 border-gray-200 hover:bg-gray-100 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer"
                            >
                              <CardContent className="p-4">
                                <div className="flex items-center gap-3 mb-3">
                                  <Avatar className="w-10 h-10">
                                    <AvatarFallback className="bg-palette-gold text-palette-navy font-bold">
                                      {getIcon(campaign.name)}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="flex-1 min-w-0">
                                    <h3 className="font-semibold text-gray-900 truncate">{campaign.name}</h3>
                                    <p className="text-sm text-gray-500 truncate">{campaign.description || 'No description'}</p>
                                  </div>
                                </div>
                                
                                {/* Campaign Details */}
                                <div className="mb-3 space-y-1">
                                  <div className="flex items-center gap-2 text-xs text-gray-600">
                                    <CalendarDays className="h-3 w-3 text-blue-500" />
                                    <span>
                                      {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No start'} - 
                                      {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No end'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-xs text-gray-600">
                                    <Repeat className="h-3 w-3 text-green-500" />
                                    <span>{campaign.postFrequency?.replace('-', ' ') || 'No frequency'}</span>
                                  </div>
                                </div>
                                
                                <div className="grid grid-cols-2 gap-2 text-center">
                                  <div>
                                    <div className="text-lg font-semibold text-gray-900">{campaignPosts.length}</div>
                                    <div className="text-xs text-gray-500">Posts</div>
                                  </div>
                                  <div>
                                    <Badge variant={campaign.status === 'active' ? 'default' : 'secondary'} className="text-xs">
                                      {campaign.status}
                                    </Badge>
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          </Link>
                        )
                      })}
                    </div>
                  )}
              </div>
            </div>
    </div>
  )
}

