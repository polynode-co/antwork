'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar, 
  FileText, 
  Clock, 
  CheckCircle2, 
  Filter, 
  AlertCircle, 
  Search,
  MoreHorizontal,
  Edit,
  Trash2,
  Twitter,
  Linkedin,
  Facebook,
  AtSign,
  Check
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost } from '@/types/database'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { FORM_STYLES } from '@/components/forms/shared/form-styles'
import Image from 'next/image'

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  
  // State management
  const [searchQuery, setSearchQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<string[]>([])
  const [platformFilter, setPlatformFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [selectedPosts, setSelectedPosts] = React.useState<Set<string>>(new Set())
  const [selectedPost, setSelectedPost] = React.useState<ScheduledPost | null>(null)
  const [sortBy, setSortBy] = React.useState<'date' | 'status' | 'campaign'>('date')
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc')

  const platformConfig: Record<string, { icon: React.ElementType; color: string; bgColor: string; name: string }> = {
    x: { icon: Twitter, color: 'text-white', bgColor: 'bg-black', name: 'X' },
    linkedin: { icon: Linkedin, color: 'text-white', bgColor: 'bg-[#0A66C2]', name: 'LinkedIn' },
    facebook: { icon: Facebook, color: 'text-white', bgColor: 'bg-[#1877F2]', name: 'Facebook' },
    threads: { icon: AtSign, color: 'text-white', bgColor: 'bg-black', name: 'Threads' }
  }

  // Reset local state when workspace changes
  React.useEffect(() => {
    setSearchQuery('')
    setStatusFilter([])
    setPlatformFilter([])
    setCampaignFilter([])
    setSelectedPosts(new Set())
    setSelectedPost(null)
  }, [workspaceId])

  // Get workspace-specific data first
  const workspaceCampaigns = campaigns.filter(c => c.workspaceId === workspaceId)
  const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)

  // Filter and search posts
  const getFilteredPosts = () => {
    const filtered = workspacePosts.filter(post => {
      // Search filter
      if (searchQuery && !post.content.text.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false
      }

      // Status filter
      if (statusFilter.length > 0) {
        const now = new Date()
        let matchesStatus = false
        for (const status of statusFilter) {
          if (status === 'scheduled' && post.status === 'scheduled' && post.scheduledFor > now) {
            matchesStatus = true
            break
          } else if (status === 'draft' && post.status === 'draft') {
            matchesStatus = true
            break
          } else if (status === 'published' && (post.status === 'published' || (post.scheduledFor <= now && post.status === 'scheduled'))) {
            matchesStatus = true
            break
          } else if (status === 'failed' && post.status === 'failed') {
            matchesStatus = true
            break
          }
        }
        if (!matchesStatus) return false
      }

      // Platform filter
      if (platformFilter.length > 0) {
        const matchesPlatform = platformFilter.some(platform => post.platforms.includes(platform as 'x' | 'linkedin' | 'facebook' | 'threads'))
        if (!matchesPlatform) return false
      }

      // Campaign filter
      if (campaignFilter.length > 0 && post.campaignId && !campaignFilter.includes(post.campaignId)) {
        return false
      }

      return true
    })

    // Sort posts
    return filtered.sort((a, b) => {
      let comparison = 0
      
      switch (sortBy) {
        case 'date':
          comparison = a.scheduledFor.getTime() - b.scheduledFor.getTime()
          break
        case 'status':
          comparison = a.status.localeCompare(b.status)
          break
        case 'campaign':
          const campaignA = campaigns.find(c => c.id === a.campaignId)?.name || ''
          const campaignB = campaigns.find(c => c.id === b.campaignId)?.name || ''
          comparison = campaignA.localeCompare(campaignB)
          break
      }

      return sortOrder === 'asc' ? comparison : -comparison
    })
  }

  const filteredPosts = getFilteredPosts()

  // Bulk operations
  const handleBulkDelete = async () => {
    if (selectedPosts.size === 0) return
    
    try {
      const deletePromises = Array.from(selectedPosts).map(async (postId) => {
        const response = await fetch('/api/posts/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ postId, userId: user?.uid })
        })
        
        if (!response.ok) {
          throw new Error(`Failed to delete post ${postId}`)
        }
      })

      await Promise.all(deletePromises)
      await refreshPosts()
      setSelectedPosts(new Set())
      toast.success(`Successfully deleted ${selectedPosts.size} post(s)`)
    } catch (error) {
      console.error('Error deleting posts:', error)
      toast.error('Failed to delete some posts')
    }
  }

  const handleSelectAll = () => {
    if (selectedPosts.size === filteredPosts.length) {
      setSelectedPosts(new Set())
    } else {
      setSelectedPosts(new Set(filteredPosts.map(post => post.id)))
    }
  }

  const handlePostClick = (post: ScheduledPost) => {
    setSelectedPost(post)
  }


  const getPostStatusTextColor = (post: ScheduledPost) => {
    const now = new Date()
    const isPast = post.scheduledFor <= now && post.status === 'scheduled'
    
    if (post.status === 'failed') return 'text-red-600'
    if (post.status === 'draft') return 'text-gray-700'
    if (isPast) return 'text-gray-600'
    return 'text-palette-navy'
  }

  const getPostDateDisplay = (post: ScheduledPost) => {
    if (post.status === 'draft') {
      return `Last edited ${post.updatedAt.toLocaleDateString('en-US', { 
        month: 'short', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })}`
    }
    
    return `${post.scheduledFor.toLocaleDateString('en-US', { 
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    })} at ${post.scheduledFor.toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit' 
    })}`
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <FileText className="w-8 h-8 text-palette-navy" />
              </div>
              <div>
                <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Posts</h1>
                <p className="text-palette-navy/60 text-lg">
                  Manage all posts across {currentWorkspace.name}
                </p>
              </div>
            </div>
            <Button 
              className={FORM_STYLES.primaryButton}
              onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
            >
              Create Post
              <Image 
                src="/logo.png" 
                alt="Antwork Logo" 
                width={16} 
                height={16}
                className="object-contain"
              />
            </Button>
          </div>
        </div>

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                  <FileText className="h-6 w-6 text-palette-navy" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.length}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.filter(post => post.status === 'draft').length}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.filter(post => post.status === 'scheduled' && post.scheduledFor > new Date()).length}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.filter(post => post.status === 'published' || (post.scheduledFor <= new Date() && post.status === 'scheduled')).length}
                  </p>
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
                  <p className="text-2xl font-bold text-palette-navy">
                    {workspacePosts.filter(post => post.status === 'failed').length}
                  </p>
                  <p className="text-sm text-gray-500">Failed</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters and Search */}
        <Card className="mb-6 border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy flex items-center gap-2">
              <Filter className="h-5 w-5" />
              Filters & Search
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Search Bar */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Search posts by content..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 border-gray-300"
              />
            </div>

            {/* Filter Controls */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Status</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start border-gray-300 bg-white">
                      {statusFilter.length === 0 ? 'All Status' : `${statusFilter.length} selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="bg-white border-gray-300 min-w-[200px]">
                    {['scheduled', 'draft', 'published', 'failed'].map((status) => {
                      const isSelected = statusFilter.includes(status)
                      return (
                        <DropdownMenuItem
                          key={status}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              setStatusFilter(statusFilter.filter(s => s !== status))
                            } else {
                              setStatusFilter([...statusFilter, status])
                            }
                          }}
                          className="cursor-pointer flex items-center justify-between"
                        >
                          <Label className="cursor-pointer capitalize">{status}</Label>
                          {isSelected && <Check className="h-4 w-4 text-palette-navy" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Platform</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start border-gray-300 bg-white">
                      {platformFilter.length === 0 ? 'All Platforms' : `${platformFilter.length} selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="bg-white border-gray-300 min-w-[200px]">
                    {[
                      { value: 'x', label: 'X (Twitter)' },
                      { value: 'linkedin', label: 'LinkedIn' },
                      { value: 'facebook', label: 'Facebook' },
                      { value: 'threads', label: 'Threads' }
                    ].map((platform) => {
                      const isSelected = platformFilter.includes(platform.value)
                      return (
                        <DropdownMenuItem
                          key={platform.value}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              setPlatformFilter(platformFilter.filter(p => p !== platform.value))
                            } else {
                              setPlatformFilter([...platformFilter, platform.value])
                            }
                          }}
                          className="cursor-pointer flex items-center justify-between"
                        >
                          <Label className="cursor-pointer">{platform.label}</Label>
                          {isSelected && <Check className="h-4 w-4 text-palette-navy" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Campaign</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start border-gray-300 bg-white">
                      {campaignFilter.length === 0 ? 'All Campaigns' : `${campaignFilter.length} selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="bg-white border-gray-300 min-w-[200px]">
                    {workspaceCampaigns.map((campaign) => {
                      const isSelected = campaignFilter.includes(campaign.id)
                      return (
                        <DropdownMenuItem
                          key={campaign.id}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              setCampaignFilter(campaignFilter.filter(c => c !== campaign.id))
                            } else {
                              setCampaignFilter([...campaignFilter, campaign.id])
                            }
                          }}
                          className="cursor-pointer flex items-center justify-between"
                        >
                          <Label className="cursor-pointer">{campaign.name}</Label>
                          {isSelected && <Check className="h-4 w-4 text-palette-navy" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Sort By</label>
                <Select value={`${sortBy}-${sortOrder}`} onValueChange={(value) => {
                  const [field, order] = value.split('-')
                  setSortBy(field as 'date' | 'status' | 'campaign')
                  setSortOrder(order as 'asc' | 'desc')
                }}>
                  <SelectTrigger className="border-gray-300">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="date-desc">Date (Newest)</SelectItem>
                    <SelectItem value="date-asc">Date (Oldest)</SelectItem>
                    <SelectItem value="status-asc">Status (A-Z)</SelectItem>
                    <SelectItem value="status-desc">Status (Z-A)</SelectItem>
                    <SelectItem value="campaign-asc">Campaign (A-Z)</SelectItem>
                    <SelectItem value="campaign-desc">Campaign (Z-A)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Bulk Actions */}
            {selectedPosts.size > 0 && (
              <div className="flex items-center gap-4 pt-4 border-t border-gray-200">
                <span className="text-sm text-gray-600">
                  {selectedPosts.size} post(s) selected
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleBulkDelete}
                  className="bg-red-600 hover:bg-red-700"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete Selected
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Posts List */}
        {filteredPosts.length > 0 ? (
          <Card className="border-gray-300 bg-white">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg text-palette-navy">
                  Posts ({filteredPosts.length})
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={selectedPosts.size === filteredPosts.length && filteredPosts.length > 0}
                    onCheckedChange={handleSelectAll}
                  />
                  <span className="text-sm text-gray-600">Select All</span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="space-y-0">
                {filteredPosts.map((post) => {
                  const campaign = campaigns.find(c => c.id === post.campaignId)
                  const isSelected = selectedPosts.has(post.id)
                  
                  return (
                    <div
                      key={post.id}
                      className={`border-b border-gray-200 last:border-b-0 p-4 hover:bg-gray-50 transition-colors ${
                        isSelected ? 'bg-blue-50' : ''
                      }`}
                    >
                      <div className="flex items-start gap-4">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => {
                            const newSelected = new Set(selectedPosts)
                            if (checked) {
                              newSelected.add(post.id)
                            } else {
                              newSelected.delete(post.id)
                            }
                            setSelectedPosts(newSelected)
                          }}
                        />
                        
                        <div 
                          className="flex-1 cursor-pointer"
                          onClick={() => handlePostClick(post)}
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-3 mb-2">
                                <div className={`flex items-center gap-2 text-sm font-semibold ${getPostStatusTextColor(post)}`}>
                                  {post.status === 'draft' ? <Clock className="h-4 w-4" /> : <Calendar className="h-4 w-4" />}
                                  {getPostDateDisplay(post)}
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
                                {campaign && (
                                  <Badge variant="outline" className="text-xs bg-purple-50 text-purple-700 border-purple-300 hover:bg-purple-50">
                                    {campaign.name}
                                  </Badge>
                                )}
                              </div>
                              <p className={`mb-3 line-clamp-2 ${getPostStatusTextColor(post)}`}>
                                {post.content.text}
                              </p>
                              <div className="flex items-center gap-2">
                                {post.platforms.map((platform) => {
                                  const config = platformConfig[platform]
                                  if (!config) return null
                                  const Icon = config.icon
                                  return (
                                    <div
                                      key={platform}
                                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md ${config.bgColor} ${config.color} text-xs font-medium`}
                                    >
                                      <Icon className="h-3.5 w-3.5" />
                                      <span>{config.name}</span>
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="bg-white border-gray-300">
                            <DropdownMenuItem onClick={() => {
                              setSelectedPost(post)
                            }}>
                              <Edit className="h-4 w-4 mr-2" />
                              View/Edit Post
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={async () => {
                                try {
                                  const response = await fetch('/api/posts/delete', {
                                    method: 'DELETE',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ postId: post.id, userId: user?.uid })
                                  })
                                  
                                  if (response.ok) {
                                    await refreshPosts()
                                    toast.success('Post deleted successfully')
                                  } else {
                                    toast.error('Failed to delete post')
                                  }
                                } catch (error) {
                                  console.error('Error deleting post:', error)
                                  toast.error('Failed to delete post')
                                }
                              }}
                              className="text-red-600"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Delete Post
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <FileText className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                {searchQuery || statusFilter.length > 0 || platformFilter.length > 0 || campaignFilter.length > 0 
                  ? 'No posts match your filters' 
                  : 'No posts yet'}
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                {searchQuery || statusFilter.length > 0 || platformFilter.length > 0 || campaignFilter.length > 0
                  ? 'Try adjusting your filters or search terms'
                  : 'Create your first post to get started'}
              </p>
              {(!searchQuery && statusFilter.length === 0 && platformFilter.length === 0 && campaignFilter.length === 0) && (
                <Button 
                  className={FORM_STYLES.primaryButton}
                  onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
                >
                  Create First Post
                  <Image 
                    src="/logo.png" 
                    alt="Antwork Logo" 
                    width={16} 
                    height={16}
                    className="object-contain"
                  />
                </Button>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Post Preview Dialog */}
      {selectedPost && (
        <PostPreviewDialog
          post={selectedPost}
          campaign={campaigns.find(c => c.id === selectedPost.campaignId)}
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
