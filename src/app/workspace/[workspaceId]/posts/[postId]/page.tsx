'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar, 
  Clock, 
  Target, 
  FileText, 
  Image as ImageIcon, 
  Edit, 
  Trash2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Archive,
  User,
  UserCheck,
  ExternalLink
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScheduledPost, Campaign, SocialAccount, PlatformError, PlatformSuccess } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { 
  RedditPreview, 
  XPreview, 
  LinkedInPreview, 
  FacebookPreview, 
  ThreadsPreview, 
  GenericPreview,
  InstagramPreview,
  YouTubePreview,
  PinterestPreview
} from '@/components/posts/platform-previews'
import { getStatusColor, getStatusIconColor, POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import { toast } from 'sonner'
import Image from 'next/image'
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog'

export default function PostDetailPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const postId = params.postId as string
  
  const { refreshPosts } = useWorkspace()
  const { user } = useAuth()
  
  const [post, setPost] = useState<ScheduledPost | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [socialAccounts, setSocialAccounts] = useState<SocialAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPost, setSelectedPost] = useState<ScheduledPost | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [selectedPlatformAccount, setSelectedPlatformAccount] = useState<SocialAccount | null>(null)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)

  useEffect(() => {
    if (!user?.uid || !workspaceId || !postId) return

    const fetchPost = async () => {
      try {
        setLoading(true)
        const response = await fetch(
          `/api/posts/${postId}?workspaceId=${workspaceId}&userId=${user.uid}`
        )

        if (!response.ok) {
          if (response.status === 404) {
            toast.error('Post not found')
            router.push(`/workspace/${workspaceId}/posts`)
            return
          }
          throw new Error('Failed to fetch post')
        }

        const data = await response.json()
        
        // Convert date strings back to Date objects (JSON serialization converts dates to strings)
        const post: ScheduledPost = {
          ...data.post,
          scheduledFor: new Date(data.post.scheduledFor),
          createdAt: new Date(data.post.createdAt),
          updatedAt: new Date(data.post.updatedAt),
          publishedAt: data.post.publishedAt ? new Date(data.post.publishedAt) : undefined,
        }
        
        const campaign: Campaign | null = data.campaign ? {
          ...data.campaign,
          startDate: new Date(data.campaign.startDate),
          endDate: new Date(data.campaign.endDate),
          createdAt: new Date(data.campaign.createdAt),
          updatedAt: new Date(data.campaign.updatedAt),
        } : null
        
        const accounts: SocialAccount[] = (data.socialAccounts || []).map((acc: Record<string, unknown>) => ({
          ...acc,
          connectedAt: new Date(acc.connectedAt as string),
          lastSyncAt: acc.lastSyncAt ? new Date(acc.lastSyncAt as string) : undefined,
          expiresAt: acc.expiresAt ? new Date(acc.expiresAt as string) : undefined,
        })) as SocialAccount[]
        
        setPost(post)
        setCampaign(campaign)
        setSocialAccounts(accounts)
      } catch (error) {
        console.error('Error fetching post:', error)
        toast.error('Failed to load post')
        router.push(`/workspace/${workspaceId}/posts`)
      } finally {
        setLoading(false)
      }
    }

    fetchPost()
  }, [user?.uid, workspaceId, postId, router])

  const handleDeleteClick = () => {
    setShowDeleteConfirmation(true)
  }

  const handleDeleteConfirm = async () => {
    if (!post || !user?.uid) return

    setIsDeleting(true)
    try {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.id, userId: user.uid })
      })
      
      if (response.ok) {
        toast.success('Post deleted successfully')
        await refreshPosts()
        router.push(`/workspace/${workspaceId}/posts`)
      } else {
        toast.error('Failed to delete post')
      }
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error('Failed to delete post')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleUpdate = async () => {
    // Refresh post data after update
    if (!user?.uid || !workspaceId || !postId) return
    
    try {
      const response = await fetch(
        `/api/posts/${postId}?workspaceId=${workspaceId}&userId=${user.uid}`
      )
      
      if (response.ok) {
        const data = await response.json()
        
        // Convert date strings back to Date objects (JSON serialization converts dates to strings)
        const post: ScheduledPost = {
          ...data.post,
          scheduledFor: new Date(data.post.scheduledFor),
          createdAt: new Date(data.post.createdAt),
          updatedAt: new Date(data.post.updatedAt),
          publishedAt: data.post.publishedAt ? new Date(data.post.publishedAt) : undefined,
        }
        
        const campaign: Campaign | null = data.campaign ? {
          ...data.campaign,
          startDate: new Date(data.campaign.startDate),
          endDate: new Date(data.campaign.endDate),
          createdAt: new Date(data.campaign.createdAt),
          updatedAt: new Date(data.campaign.updatedAt),
        } : null
        
        const accounts: SocialAccount[] = (data.socialAccounts || []).map((acc: Record<string, unknown>) => ({
          ...acc,
          connectedAt: new Date(acc.connectedAt as string),
          lastSyncAt: acc.lastSyncAt ? new Date(acc.lastSyncAt as string) : undefined,
          expiresAt: acc.expiresAt ? new Date(acc.expiresAt as string) : undefined,
        })) as SocialAccount[]
        
        setPost(post)
        setCampaign(campaign)
        setSocialAccounts(accounts)
        await refreshPosts()
      }
    } catch (error) {
      console.error('Error refreshing post:', error)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <BrandedLoading />
      </div>
    )
  }

  if (!post) {
    return (
      <div className="container mx-auto px-4 py-8">
        <EmptyState
          title="Post not found"
          description="The post you're looking for doesn't exist or has been deleted."
          action={{
            label: 'Back to Posts',
            onClick: () => router.push(`/workspace/${workspaceId}/posts`),
            icon: ArrowLeft
          }}
        />
      </div>
    )
  }


  const getStatusIcon = (status: string) => {
    const iconColor = getStatusIconColor(status as PostStatus)
    switch (status) {
      case 'scheduled':
        return <Clock className={`h-5 w-5 ${iconColor}`} />
      case 'published':
        return <CheckCircle2 className={`h-5 w-5 ${iconColor}`} />
      case 'failed':
        return <AlertCircle className={`h-5 w-5 ${iconColor}`} />
      case 'draft':
        return <Archive className={`h-5 w-5 ${iconColor}`} />
      default:
        return <FileText className={`h-5 w-5 ${POST_STATUS_COLORS.draft.icon}`} />
    }
  }

  const renderPlatformPreview = (account: SocialAccount, post: ScheduledPost) => {
    switch (account.platform) {
      case 'x':
        return <XPreview post={post} account={account} />
      case 'linkedin':
        return <LinkedInPreview post={post} account={account} />
      case 'facebook':
        return <FacebookPreview post={post} account={account} />
      case 'threads':
        return <ThreadsPreview post={post} account={account} />
      case 'reddit':
        return <RedditPreview post={post} account={account} />
      case 'instagram':
        return <InstagramPreview post={post} account={account} />
      case 'youtube':
        return <YouTubePreview post={post} account={account} />
      case 'pinterest':
        return <PinterestPreview post={post} account={account} />
      default:
        return <GenericPreview post={post} account={account} />
    }
  }

  const isPastDate = post.scheduledFor <= new Date()

  return (
    <div className="min-h-screen bg-palette-cream">
      <div className="container mx-auto px-4 py-8 max-w-5xl">
        {/* Header */}
        <div className="mb-6">
          <Button
            variant="ghost"
            onClick={() => router.push(`/workspace/${workspaceId}/posts`)}
            className="mb-4 text-palette-navy hover:text-palette-navy/80"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Posts
          </Button>
          
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-2">
                {getStatusIcon(post.status)}
                <Badge 
                  variant="outline" 
                  className={`text-sm px-3 py-1 ${getStatusColor(post.status as PostStatus)}`}
                >
                  {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
                </Badge>
                {isPastDate && post.status === 'scheduled' && (
                  <Badge variant="outline" className="text-sm px-3 py-1 bg-amber-50 text-amber-700 border-amber-200">
                    Past Due
                  </Badge>
                )}
              </div>
              <h1 className="text-2xl md:text-3xl font-bold text-palette-navy">Post Details</h1>
            </div>
            
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedPost(post)}
                className="border-2 border-gray-300 hover:border-palette-navy hover:bg-gray-50 text-palette-navy font-medium"
              >
                <Edit className="h-4 w-4 mr-2" />
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDeleteClick}
                disabled={isDeleting}
                className="border-2 border-red-200 hover:border-red-300 hover:bg-red-50 text-red-600 font-medium"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete
              </Button>
            </div>
          </div>

          {/* All Metadata Chips */}
          <TooltipProvider delayDuration={300}>
            <div className="flex items-center gap-2 md:gap-3 flex-wrap mb-6">
            {/* Campaign Chip - Outer Left */}
            {campaign && (
              <button
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)}
                className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 text-amber-700 px-3 py-1.5 text-xs font-semibold hover:bg-amber-100 cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2"
              >
                <Target className="h-3 w-3 mr-1.5" />
                <span className="font-medium">{campaign.name}</span>
              </button>
            )}

            {/* Date Chip */}
            <Badge variant="outline" className="text-xs px-3 py-1.5 bg-blue-50 border-blue-200 text-blue-700 whitespace-nowrap">
              <Calendar className="h-3 w-3 mr-1.5" />
              <span className="font-medium">Date:</span>
              <span className="ml-1">{post.scheduledFor.toLocaleDateString('en-US', { 
                month: 'numeric',
                day: 'numeric', 
                year: 'numeric'
              })}</span>
            </Badge>

            {/* Time Chip */}
            <Badge variant="outline" className="text-xs px-3 py-1.5 bg-green-50 border-green-200 text-green-700 whitespace-nowrap">
              <Clock className="h-3 w-3 mr-1.5" />
              <span className="font-medium">Time:</span>
              <span className="ml-1">{post.scheduledFor.toLocaleTimeString('en-US', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: true
              })}</span>
            </Badge>

            {/* Created Chip */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="text-xs px-3 py-1.5 bg-gray-50 border-gray-200 text-gray-700 whitespace-nowrap cursor-default">
                  <User className="h-3 w-3 mr-1.5" />
                  <span className="font-medium">Created:</span>
                  <span className="ml-1">{post.createdAt.toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric'
                  })}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                <p>{post.createdAt.toLocaleString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                })}</p>
              </TooltipContent>
            </Tooltip>

            {/* Updated Chip */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="text-xs px-3 py-1.5 bg-gray-50 border-gray-200 text-gray-700 whitespace-nowrap cursor-default">
                  <UserCheck className="h-3 w-3 mr-1.5" />
                  <span className="font-medium">Updated:</span>
                  <span className="ml-1">{post.updatedAt.toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric'
                  })}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                <p>{post.updatedAt.toLocaleString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                })}</p>
              </TooltipContent>
            </Tooltip>
          </div>
          </TooltipProvider>
        </div>

        {/* Main Content */}
        <div className="space-y-6">

        {/* Publishing Platforms - Social Accounts */}
        <div>
          <h2 className="text-lg font-semibold text-palette-navy mb-4">Publishing Platforms</h2>
          {socialAccounts.length > 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-3">
                {socialAccounts.map((account) => {
                  const platformStatus = post.platformStatus?.[account.platform as keyof typeof post.platformStatus]
                  
                  return (
                    <div 
                      key={account.id}
                      className="relative flex flex-col items-center group"
                    >
                      <button
                        onClick={() => setSelectedPlatformAccount(selectedPlatformAccount?.id === account.id ? null : account)}
                        className={`transition-all hover:scale-105 rounded-lg ${
                          selectedPlatformAccount?.id === account.id ? 'bg-black/10 p-1' : ''
                        }`}
                      >
                        <ConnectedSocialAccount
                          account={account}
                          size="sm"
                          showConnectedDate={false}
                        />
                      </button>
                      {/* Status Badge */}
                      {platformStatus && (
                        <div className="mt-1 flex items-center gap-2">
                          {(() => {
                            const isSuccess = platformStatus === 'success' || 
                              (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success');
                            const successDetails = isSuccess && typeof platformStatus === 'object' ? platformStatus as PlatformSuccess : null;
                            
                            return (
                              <>
                                <Badge 
                                  variant={isSuccess ? 'default' : 'destructive'}
                                  className="text-[10px] px-1.5 py-0.5"
                                >
                                  {isSuccess ? (
                                    <>
                                      <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                      Published
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="h-2.5 w-2.5 mr-0.5" />
                                      Failed
                                    </>
                                  )}
                                </Badge>
                                {successDetails?.publishedUrl && (
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-5 w-5 p-0"
                                          onClick={() => window.open(successDetails.publishedUrl, '_blank')}
                                        >
                                          <ExternalLink className="h-3 w-3" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                                        <p>View on {account.platform.charAt(0).toUpperCase() + account.platform.slice(1)}</p>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              
              {/* Error Details for Failed Platforms */}
              {post.platformStatus && Object.values(post.platformStatus).some(status => 
                typeof status === 'object' && status !== null && 'status' in status && status.status === 'failed'
              ) && (
                <Card className="border-red-200 bg-red-50">
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-5 w-5 text-red-600" />
                      <CardTitle className="text-lg font-semibold text-red-600">Publishing Errors</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {Object.entries(post.platformStatus).map(([platform, status]) => {
                      const isError = typeof status === 'object' && status !== null && 'status' in status && status.status === 'failed'
                      const isSuccess = typeof status === 'object' && status !== null && 'status' in status && status.status === 'success'
                      const errorDetails = isError ? status as PlatformError : null
                      const successDetails = isSuccess ? status as PlatformSuccess : null
                      
                      const platformDisplayName = platform.charAt(0).toUpperCase() + platform.slice(1)
                      
                      // Show error details
                      if (errorDetails) {
                        return (
                          <div key={platform} className="p-3 bg-white rounded-lg border border-red-200">
                            <div className="flex items-center gap-2 mb-2">
                              <span className="text-sm font-semibold text-red-700">{platformDisplayName}</span>
                              {errorDetails.statusCode && (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 border-red-300 text-red-700 bg-red-100">
                                  Status {errorDetails.statusCode}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-red-600 mb-2 break-words">{errorDetails.errorMessage}</p>
                          </div>
                        )
                      }
                      
                      // Show success with link
                      if (successDetails?.publishedUrl) {
                        return (
                          <div key={platform} className="p-3 bg-white rounded-lg border border-green-200 bg-green-50">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-sm font-semibold text-green-700">{platformDisplayName}</span>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-6 px-2 text-xs border-green-300 text-green-700 hover:bg-green-100"
                                onClick={() => window.open(successDetails.publishedUrl, '_blank')}
                                title={`View on ${platformDisplayName}`}
                              >
                                <ExternalLink className="h-3 w-3 mr-1" />
                                View Post
                              </Button>
                            </div>
                            <p className="text-xs text-green-600">Successfully published</p>
                          </div>
                        )
                      }
                      
                      return null
                    })}
                  </CardContent>
                </Card>
              )}
            </div>
          ) : post.platforms.length > 0 ? (
            <div className="text-center py-8 text-gray-500">
              <FileText className="h-12 w-12 mx-auto mb-2 text-gray-400" />
              <p className="text-sm">Platforms selected but no accounts found</p>
            </div>
          ) : (
            <div className="text-center py-8 text-gray-500">
              <FileText className="h-12 w-12 mx-auto mb-2 text-gray-400" />
              <p className="text-sm">No platforms selected</p>
            </div>
          )}
        </div>

        <Separator />

        {/* Platform Preview */}
        {selectedPlatformAccount && post && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-palette-navy">
                Preview on {selectedPlatformAccount.platform.charAt(0).toUpperCase() + selectedPlatformAccount.platform.slice(1)}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedPlatformAccount(null)}
              >
                Close
              </Button>
            </div>
            {renderPlatformPreview(selectedPlatformAccount, post)}
          </div>
        )}

        {/* Media Attachments */}
        {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
          <Card className="border-gray-200 bg-white">
            <CardHeader>
              <div className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5 text-palette-navy" />
                <CardTitle className="text-lg font-semibold text-palette-navy">
                  Media Attachments ({post.content.mediaUrls.length})
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4">
                {post.content.mediaUrls.map((url, index) => {
                  // Determine media type from URL
                  const urlLower = url.toLowerCase()
                  const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)
                  const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)
                  
                  return (
                    <div 
                      key={url}
                      className="relative aspect-video bg-gray-100 rounded-lg overflow-hidden border-2 border-gray-200 hover:border-palette-gold/50 transition-colors group"
                    >
                      {isVideo ? (
                        <video
                          src={url}
                          controls
                          className="w-full h-full object-cover"
                          preload="metadata"
                        />
                      ) : isImage ? (
                        <Image
                          src={url}
                          alt={`Media ${index + 1}`}
                          fill
                          className="object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-gray-400">
                          <FileText className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => window.open(url, '_blank')}
                        >
                          View Full Size
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        )}


        {/* Error Message */}
        {post.errorMessage && (
          <>
            <Separator />
            <Card className="border-red-200 bg-red-50">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <CardTitle className="text-lg font-semibold text-red-600">Error Message</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-red-700">{post.errorMessage}</p>
              </CardContent>
            </Card>
          </>
        )}
        </div>

        {/* Edit Dialog */}
        {selectedPost && (
          <PostPreviewDialog
            post={selectedPost}
            campaign={campaign || undefined}
            open={!!selectedPost}
            onOpenChange={(open) => !open && setSelectedPost(null)}
            onUpdate={handleUpdate}
            onDelete={handleDeleteClick}
          />
        )}

        {/* Delete Confirmation Dialog */}
        <DeletePostConfirmationDialog
          open={showDeleteConfirmation}
          onOpenChange={setShowDeleteConfirmation}
          onConfirm={async () => {
            await handleDeleteConfirm()
            setShowDeleteConfirmation(false)
          }}
          isDeleting={isDeleting}
        />
      </div>
    </div>
  )
}

