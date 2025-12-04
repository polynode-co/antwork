'use client'

import React, { useState, useEffect, useMemo } from 'react'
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
  ExternalLink
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScheduledPost, Campaign, SocialAccount, PlatformError, PlatformSuccess } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { PostPreviewDialog } from '@/components/posts/previews/post-preview-dialog'
import { 
  RedditPreview, 
  XPreview, 
  LinkedInPreview, 
  FacebookPreview, 
  ThreadsPreview, 
  InstagramPreview,
  YouTubePreview,
  PinterestPreview,
  TikTokPreview
} from '@/components/posts/previews/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/previews/platform-previews/mobile-phone-frame'
import { getStatusColor, getStatusIconColor, POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import { toast } from 'sonner'
import Image from 'next/image'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'

// Helper function to extract platforms and accounts from a post
const getPostPlatformAccounts = (
  post: ScheduledPost, 
  socialAccounts: SocialAccount[]
): Array<{ platform: string; account: SocialAccount | null }> => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const result: Array<{ platform: string; account: SocialAccount | null }> = []
  const seen = new Set<string>()
  
  for (const platformOrId of post.platforms) {
    // Check if it's already a platform name
    if (supportedPlatforms.includes(platformOrId)) {
      const key = `platform-${platformOrId}`
      if (!seen.has(key)) {
        seen.add(key)
        result.push({ platform: platformOrId, account: null })
      }
    } else {
      // Otherwise, treat it as an account ID and look it up
      const account = socialAccounts.find(acc => acc.id === platformOrId)
      if (account && account.platform) {
        const key = `account-${account.id}`
        if (!seen.has(key)) {
          seen.add(key)
          result.push({ platform: account.platform, account })
        }
      }
    }
  }
  
  return result
}

// Helper function to get platform status
const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | 'pending' | 'scheduled' | 'draft' => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  
  // If post is draft, all platforms are draft
  if (post.status === 'draft') return 'draft'
  
  // Check if scheduled time has passed
  const isPastScheduledTime = post.scheduledFor <= new Date()
  
  // If post is scheduled and not yet published, check if platform has status
  if (post.status === 'scheduled' && !isPastScheduledTime) {
    if (!status) return 'scheduled'
  }
  
  // Handle explicit string status
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  // Handle explicit object status
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  // If there's no explicit status recorded:
  // - If scheduled time has passed, it means publishing should have happened but didn't = failed
  // - If scheduled time hasn't passed, it's still scheduled
  if (isPastScheduledTime) {
    // Time has passed but no status recorded = failed (publishing should have happened)
    return 'failed'
  }
  
  // Still scheduled, no status yet
  return 'scheduled'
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

// Get platform display name
const getPlatformDisplayName = (platform: string): string => {
  switch (platform) {
    case 'x':
      return 'X (Twitter)'
    case 'linkedin':
      return 'LinkedIn'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube'
    case 'instagram':
      return 'Instagram'
    case 'reddit':
      return 'Reddit'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform
  }
}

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
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light')

  // Determine the primary platform/account for this post
  const primaryPlatformAccount = useMemo(() => {
    if (!post || socialAccounts.length === 0) return null
    
    const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
    if (platformAccounts.length === 0) return null
    
    // Prefer account over platform-only, and take the first one
    const firstWithAccount = platformAccounts.find(pa => pa.account !== null)
    if (firstWithAccount && firstWithAccount.account) {
      return {
        platform: firstWithAccount.platform,
        account: firstWithAccount.account,
        platformStatus: getPlatformStatus(post, firstWithAccount.platform)
      }
    }
    
    // Fallback to first platform
    const first = platformAccounts[0]
    // Try to find an account for this platform
    const accountForPlatform = socialAccounts.find(acc => acc.platform === first.platform && acc.isActive)
    return {
      platform: first.platform,
      account: accountForPlatform || null,
      platformStatus: getPlatformStatus(post, first.platform)
    }
  }, [post, socialAccounts])

  useEffect(() => {
    if (!user?.uid || !workspaceId || !postId) return

    const fetchPost = async () => {
      try {
        setLoading(true)
        const response = await fetch(
          `/api/app/posts/${postId}?workspaceId=${workspaceId}&userId=${user.uid}`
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
      const response = await fetch('/api/app/posts/delete', {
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
        `/api/app/posts/${postId}?workspaceId=${workspaceId}&userId=${user.uid}`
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

  const renderPlatformPreview = (account: SocialAccount | null, platform: string, post: ScheduledPost) => {
    if (!account) return null

    // Create media types mapping for preview
    const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
    if (post.content?.mediaUrls) {
      post.content.mediaUrls.forEach(url => {
        // Determine media type from URL/file extension
        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
        
        let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
        
        if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)) {
          mediaType = 'image'
        } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
          mediaType = 'video'
        } else if (/\.pdf$/i.test(path)) {
          mediaType = 'pdf'
        } else {
          const urlLower = url.toLowerCase()
          if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)) {
            mediaType = 'image'
          } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)) {
            mediaType = 'video'
          } else if (/\.pdf$/i.test(urlLower)) {
            mediaType = 'pdf'
          }
        }
        
        mediaTypesMap.set(url, mediaType)
      })
    }

    const renderContent = () => {
      switch (account.platform) {
        case 'x':
          return <XPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'linkedin':
          return <LinkedInPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'facebook':
          return <FacebookPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'threads':
          return <ThreadsPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'reddit':
          return <RedditPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'instagram':
          return <InstagramPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'youtube':
          return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'pinterest':
          return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        case 'tiktok':
          return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
        default:
          // All supported platforms should have dedicated previews
          console.warn(`No preview component found for platform: ${account.platform}`)
          return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
      }
    }

    // Get all accounts for the same platform (for platform switching if multiple accounts)
    const platformAccounts = socialAccounts.filter(acc => 
      acc.platform === account.platform && acc.isActive
    )

    const handleToggleTheme = () => {
      setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')
    }

    return (
      <MobilePhoneFrame
        currentAccount={account}
        selectedAccounts={platformAccounts.length > 1 ? platformAccounts : []}
        hideSidebar={platformAccounts.length <= 1}
        hideThemeToggle={false}
        theme={previewTheme}
        toggleTheme={handleToggleTheme}
      >
        {renderContent()}
      </MobilePhoneFrame>
    )
  }

  const isPastDate = post.scheduledFor <= new Date()
  
  // Get platform status details
  const platformStatusObj = primaryPlatformAccount 
    ? post.platformStatus?.[primaryPlatformAccount.platform as keyof typeof post.platformStatus]
    : null
  
  const isSuccess = platformStatusObj === 'success' || 
    (typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'success')
  const isFailed = typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'failed'
  const successDetails = isSuccess && typeof platformStatusObj === 'object' ? platformStatusObj as PlatformSuccess : null
  const errorDetails = isFailed ? platformStatusObj as PlatformError : null
  
  const platformLogo = primaryPlatformAccount ? getPlatformLogo(primaryPlatformAccount.platform) : null
  const platformDisplayName = primaryPlatformAccount ? getPlatformDisplayName(primaryPlatformAccount.platform) : 'Unknown Platform'

  if (!primaryPlatformAccount) {
    return (
      <div className="min-h-screen bg-[#f5f6f8]">
        <div className="container mx-auto px-4 py-8 max-w-5xl">
          <Button
            variant="ghost"
            onClick={() => router.push(`/workspace/${workspaceId}/posts`)}
            className="mb-4 text-palette-navy hover:text-palette-navy/80"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Posts
          </Button>
          <EmptyState
            title="No Platform Account Found"
            description="This post doesn't have an associated platform account."
            action={{
              label: 'Back to Posts',
              onClick: () => router.push(`/workspace/${workspaceId}/posts`),
              icon: ArrowLeft
            }}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-white">
      <div className="container mx-auto px-4 py-6 md:py-8 max-w-7xl">
        {/* Back Button */}
        <Button
          variant="ghost"
          onClick={() => router.push(`/workspace/${workspaceId}/posts`)}
          className="mb-4 text-palette-navy hover:text-palette-navy/80"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Posts
        </Button>

        {/* Main Content Grid - Includes Header and Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column - Header & Content (7/12 width on large screens) */}
          <div className="lg:col-span-7 space-y-6">
            {/* Header */}
            <div>
              <div className="flex flex-col md:flex-row md:items-center gap-4 mb-6">
                <div className="flex items-center gap-4">
                  {/* Platform/Account Display */}
                  <div className="flex items-center gap-4 rounded-lg p-4 bg-transparent">
                    {platformLogo && (
                      <div className="flex-shrink-0 w-12 h-12 rounded-lg bg-gray-50 flex items-center justify-center border border-gray-200">
                        <Image
                          src={platformLogo}
                          alt={platformDisplayName}
                          width={24}
                          height={24}
                          className="object-contain"
                        />
                      </div>
                    )}
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-semibold text-gray-900">{platformDisplayName}</span>
                      {primaryPlatformAccount.account && (
                        <span className="text-xs text-gray-500 truncate">{primaryPlatformAccount.account.accountName}</span>
                      )}
                    </div>
                  </div>
                  
                  {/* Status Badge */}
                  <div className="flex items-center gap-2">
                    {getStatusIcon(post.status)}
                    <Badge 
                      variant="outline" 
                      className={`text-sm px-3 py-1.5 ${getStatusColor(post.status as PostStatus)}`}
                    >
                      {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
                    </Badge>
                    {isPastDate && post.status === 'scheduled' && (
                      <Badge variant="outline" className="text-sm px-3 py-1.5 bg-amber-50 text-amber-700 border-amber-200">
                        Past Due
                      </Badge>
                    )}
                    {primaryPlatformAccount.platformStatus === 'success' && (
                      <Badge variant="default" className="text-sm px-3 py-1.5 bg-green-50 text-green-700 border-green-200">
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                        Published
                      </Badge>
                    )}
                    {primaryPlatformAccount.platformStatus === 'failed' && (
                      <Badge variant="destructive" className="text-sm px-3 py-1.5">
                        <XCircle className="h-3 w-3 mr-1" />
                        Failed
                      </Badge>
                    )}
                  </div>
                  
                  {/* Action Bar */}
                  <div className="flex items-center gap-2 ml-2">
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
                
                {successDetails?.publishedUrl && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(successDetails.publishedUrl, '_blank')}
                    className="border-2 border-green-300 hover:border-green-400 hover:bg-green-50 text-green-700 font-medium"
                  >
                    <ExternalLink className="h-4 w-4 mr-2" />
                    View Live Post
                  </Button>
                )}
              </div>

              {/* Metadata Chips */}
              <TooltipProvider delayDuration={300}>
                <div className="flex items-center gap-2 md:gap-3 flex-wrap">
                  {campaign && (
                    <button
                      onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)}
                      className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 text-amber-700 px-3 py-1.5 text-xs font-semibold hover:bg-amber-100 cursor-pointer transition-colors"
                    >
                      <Target className="h-3 w-3 mr-1.5" />
                      <span className="font-medium">{campaign.name}</span>
                    </button>
                  )}
                  <Badge variant="outline" className="text-xs px-3 py-1.5 bg-blue-50 border-blue-200 text-blue-700 whitespace-nowrap">
                    <Calendar className="h-3 w-3 mr-1.5" />
                    <span className="font-medium">{post.scheduledFor.toLocaleDateString('en-US', { 
                      month: 'short',
                      day: 'numeric', 
                      year: 'numeric'
                    })}</span>
                    <span className="ml-1.5">at</span>
                    <span className="ml-1.5">{post.scheduledFor.toLocaleTimeString('en-US', { 
                      hour: '2-digit', 
                      minute: '2-digit',
                      hour12: true
                    })}</span>
                  </Badge>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge variant="outline" className="text-xs px-3 py-1.5 bg-gray-50 border-gray-200 text-gray-700 whitespace-nowrap cursor-default">
                        <User className="h-3 w-3 mr-1.5" />
                        <span className="font-medium">Created {post.createdAt.toLocaleDateString('en-US', {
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
                </div>
              </TooltipProvider>
            </div>
            {/* Post Content */}
            <div className="rounded-lg p-6 bg-transparent">
              <div className="flex items-center gap-2 mb-4">
                <FileText className="h-5 w-5 text-palette-navy" />
                <h2 className="text-lg font-semibold text-palette-navy">Post Content</h2>
                        </div>
              <div className="prose prose-sm max-w-none">
                <p className="text-gray-700 whitespace-pre-wrap break-words">
                  {post.content.text || 'No content'}
                </p>
              </div>
              </div>
              
            {/* Post Details */}
            <div className="rounded-lg p-6 bg-transparent">
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-lg font-semibold text-palette-navy">Details</h2>
              </div>
              <div className="space-y-3">
                {/* Post ID */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-500">Post ID</span>
                  <span className="text-gray-900 font-mono text-xs">{post.id}</span>
                </div>
                <Separator />
                
                {/* Status */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-500">Status</span>
                  <Badge variant="outline" className={getStatusColor(post.status as PostStatus)}>
                    {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
                  </Badge>
                </div>
                <Separator />
                
                {/* All Platforms */}
                <div className="flex items-start justify-between text-sm">
                  <span className="text-gray-500 pt-1">Platforms</span>
                  <div className="flex flex-wrap gap-2 justify-end max-w-[70%]">
                    {getPostPlatformAccounts(post, socialAccounts).map(({ platform, account }) => {
                      const logoPath = getPlatformLogo(platform)
                      const platformStatusObj = post.platformStatus?.[platform as keyof typeof post.platformStatus]
                      const isSuccess = platformStatusObj === 'success' || 
                        (typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'success')
                      const isFailed = typeof platformStatusObj === 'object' && platformStatusObj !== null && 'status' in platformStatusObj && platformStatusObj.status === 'failed'
                      
                      return (
                        <div key={`${platform}-${account?.id || 'no-account'}`} className="flex items-center gap-1.5">
                          {logoPath && (
                            <Image
                              src={logoPath}
                              alt={getPlatformDisplayName(platform)}
                              width={14}
                              height={14}
                              className="object-contain"
                            />
                          )}
                          <Badge 
                            variant={isSuccess ? 'default' : isFailed ? 'destructive' : 'outline'}
                            className={`text-xs px-2 py-0.5 ${
                              isSuccess 
                                ? 'bg-green-50 text-green-700 border-green-200'
                                : isFailed
                                ? ''
                                : 'bg-gray-50 text-gray-700 border-gray-200'
                            }`}
                          >
                            {isSuccess && <CheckCircle2 className="h-2.5 w-2.5 mr-1" />}
                            {isFailed && <XCircle className="h-2.5 w-2.5 mr-1" />}
                            {getPlatformDisplayName(platform)}
                            {account && (
                              <span className="ml-1 text-xs opacity-75">({account.accountName})</span>
                            )}
                          </Badge>
                        </div>
                      )
                    })}
                  </div>
                </div>
                <Separator />
                
                {/* Scheduled Date */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-500">Scheduled For</span>
                  <span className="text-gray-900 font-medium">
                    {post.scheduledFor.toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true
                    })}
                  </span>
                </div>
                <Separator />
                
                {/* Created Date */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-500">Created</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="text-gray-900 font-medium cursor-help">
                        {post.createdAt.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric'
                        })}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="bg-gray-900 text-white text-xs">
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
                </div>
                <Separator />
                
                {/* Updated Date */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-500">Last Updated</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="text-gray-900 font-medium cursor-help">
                        {post.updatedAt.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric'
                        })}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="bg-gray-900 text-white text-xs">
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
                
                {/* Published Date */}
                {post.publishedAt && (
                  <>
                    <Separator />
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500">Published</span>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="text-gray-900 font-medium cursor-help">
                            {post.publishedAt.toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="bg-gray-900 text-white text-xs">
                          <p>{post.publishedAt.toLocaleString('en-US', {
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
                  </>
                )}
                
                {/* Campaign Planning Fields */}
                {(post.primaryPurpose || post.postStructure || post.theme || post.toneOfVoice) && (
                  <>
                    <Separator />
                    <div className="space-y-2">
                      <span className="text-gray-500 text-sm font-medium">Campaign Planning</span>
                      {post.primaryPurpose && (
                        <div className="flex items-start justify-between text-sm">
                          <span className="text-gray-500">Primary Purpose</span>
                          <span className="text-gray-900 font-medium text-right max-w-[70%]">{post.primaryPurpose}</span>
                        </div>
                      )}
                      {post.postStructure && (
                        <div className="flex items-start justify-between text-sm">
                          <span className="text-gray-500">Post Structure</span>
                          <span className="text-gray-900 font-medium text-right max-w-[70%]">{post.postStructure}</span>
                        </div>
                      )}
                      {post.theme && (
                        <div className="flex items-start justify-between text-sm">
                          <span className="text-gray-500">Theme</span>
                          <span className="text-gray-900 font-medium text-right max-w-[70%]">{post.theme}</span>
                        </div>
                      )}
                      {post.toneOfVoice && (
                        <div className="flex items-start justify-between text-sm">
                          <span className="text-gray-500">Tone of Voice</span>
                          <span className="text-gray-900 font-medium text-right max-w-[70%]">{post.toneOfVoice}</span>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
            
            {/* Hashtags and Mentions */}
            {(post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0) ? (
              <div className="rounded-lg p-6 bg-transparent">
                <div className="flex items-center gap-2 mb-4">
                  <h2 className="text-lg font-semibold text-palette-navy">Tags & Mentions</h2>
                </div>
                <div className="space-y-3">
                  {post.content.hashtags && post.content.hashtags.length > 0 && (
                    <div>
                  <span className="text-sm text-gray-500 mb-2 block">Hashtags</span>
                  <div className="flex flex-wrap gap-2">
                    {post.content.hashtags.map((hashtag, index) => (
                      <Badge key={index} variant="outline" className="text-xs px-2 py-1 bg-blue-50 text-blue-700 border-blue-200">
                        #{hashtag}
                      </Badge>
                    ))}
                  </div>
                </div>
                  )}
                  {post.content.mentions && post.content.mentions.length > 0 && (
                    <div>
                  <span className="text-sm text-gray-500 mb-2 block">Mentions</span>
                  <div className="flex flex-wrap gap-2">
                    {post.content.mentions.map((mention, index) => (
                      <Badge key={index} variant="outline" className="text-xs px-2 py-1 bg-purple-50 text-purple-700 border-purple-200">
                        @{mention}
                      </Badge>
                    ))}
                  </div>
                </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* Error Details */}
            {errorDetails && (
              <div className="border border-red-200 rounded-lg p-6 bg-red-50/50">
                <div className="flex items-center gap-2 mb-4">
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <h2 className="text-lg font-semibold text-red-600">Publishing Error</h2>
                </div>
                <div className="p-3 bg-transparent rounded-lg border border-red-200">
                  {errorDetails.statusCode && (
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline" className="text-xs px-1.5 py-0.5 border-red-300 text-red-700 bg-red-100">
                        Status {errorDetails.statusCode}
                      </Badge>
            </div>
          )}
                  <p className="text-sm text-red-700 mb-2 break-words">{errorDetails.errorMessage}</p>
                  {errorDetails.actionableAdvice && (
                    <p className="text-xs text-red-600 mt-2 break-words">{errorDetails.actionableAdvice}</p>
                  )}
            </div>
          </div>
        )}

        {/* Media Attachments */}
        {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
              <div className="rounded-lg p-6 bg-transparent">
                <div className="flex items-center gap-2 mb-4">
                <ImageIcon className="h-5 w-5 text-palette-navy" />
                  <h2 className="text-lg font-semibold text-palette-navy">
                  Media Attachments ({post.content.mediaUrls.length})
                  </h2>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {post.content.mediaUrls.map((url, index) => {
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
              </div>
        )}

            {/* General Error Message */}
        {post.errorMessage && (
              <div className="border border-red-200 rounded-lg p-6 bg-red-50/50">
                <div className="flex items-center gap-2 mb-4">
                  <AlertCircle className="h-5 w-5 text-red-600" />
                  <h2 className="text-lg font-semibold text-red-600">Error Message</h2>
                </div>
                <p className="text-sm text-red-700">{post.errorMessage}</p>
              </div>
            )}
          </div>

          {/* Right Column - Preview (5/12 width on large screens, sticky and aligned with header) */}
          <div className="lg:col-span-5 flex items-start justify-end lg:sticky lg:top-0 lg:self-start">
            {/* Platform Preview */}
            {primaryPlatformAccount.account && (
              <div className="flex justify-end">
                {renderPlatformPreview(primaryPlatformAccount.account, primaryPlatformAccount.platform, post)}
              </div>
            )}
          </div>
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

