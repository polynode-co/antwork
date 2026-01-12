'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { 
  Calendar, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  MoreHorizontal,
  Edit,
  Trash2,
  FileText,
  Image as ImageIcon,
  Hash,
  Target,
  Layout,
  Palette,
  MessageSquare,
  RotateCw,
  ExternalLink,
  Send
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { POST_STATUS_COLORS } from '@/lib/status-constants'
import { renderBoldText, canEditOrDeletePost } from '@/lib/utils'
import { MediaPreviewDialog } from '../dialogs/media-preview-dialog'
import { useAuth } from '@/components/auth/auth-context'
import { toast } from 'sonner'
import { getPublishedUrl } from '../shared/table-utils'
import { useTranslations } from 'next-intl'

// Helper function to get platform status
const getPlatformStatus = (post: ScheduledPost, platform: string): 'success' | 'failed' | null => {
  const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
  if (!status) return null
  
  // Handle string status
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  
  // Handle object status
  if (typeof status === 'object' && status !== null && 'status' in status) {
    if (status.status === 'success') return 'success'
    if (status.status === 'failed') return 'failed'
  }
  
  return null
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

interface PostsTableProps {
  posts: ScheduledPost[]
  campaigns?: Campaign[]
  socialAccounts?: SocialAccount[] // Social accounts to map account IDs to platforms
  selectedPosts?: Set<string>
  onSelectPost?: (postId: string, checked: boolean) => void
  onSelectAll?: (checked: boolean) => void
  onPostClick?: (post: ScheduledPost) => void
  onEditPost?: (post: ScheduledPost) => void
  onDeletePost?: (post: ScheduledPost) => void
  showCheckboxes?: boolean
  showActions?: boolean
  title?: string
}

const getPostStatusTextColor = (post: ScheduledPost) => {
  const now = new Date()
  const isPast = post.scheduledFor <= now && post.status === 'scheduled'
  
  if (post.status === 'failed') return 'text-red-500 dark:text-red-500'
  if (post.status === 'draft') return 'text-palette-cream/70 dark:text-palette-cream/70'
  if (isPast) return 'text-palette-cream/70 dark:text-palette-cream/70'
  return 'text-palette-cream dark:text-palette-cream'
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

// Helper function to extract unique platforms from a post
// Handles both platform names and account IDs
const getPostPlatforms = (post: ScheduledPost, socialAccounts: SocialAccount[] = []): string[] => {
  const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
  const platformSet = new Set<string>()
  
  for (const platformOrId of post.platforms) {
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
  }
  
  return Array.from(platformSet)
}

export function PostsTable({
  posts,
  campaigns = [],
  socialAccounts = [],
  selectedPosts = new Set(),
  onSelectPost,
  onSelectAll,
  onPostClick,
  onEditPost,
  onDeletePost,
  showCheckboxes = true,
  showActions = true,
  title
}: PostsTableProps) {
  const tToasts = useTranslations('toasts.common')
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)
  const [isUnscheduling, setIsUnscheduling] = useState<string | null>(null)
  const [isPostingNow, setIsPostingNow] = useState<string | null>(null)
  const { user } = useAuth()
  const allSelected = posts.length > 0 && selectedPosts.size === posts.length

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[]) => {
    e.preventDefault()
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: 0 })
    }
  }

  const handleUnschedule = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled') {
      toast.error(tToasts('onlyScheduledCanUnscheduled'))
      return
    }

    setIsUnscheduling(post.id)
    try {
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postIds: [post.id], userId: user.uid })
      })

      const data = await response.json()
      if (response.ok && data.success) {
        toast.success(tToasts('postUnscheduled'))
        // Refresh the page or trigger a refresh callback if available
        window.location.reload()
      } else {
        toast.error(data.error || tToasts('failedUnschedule'))
      }
    } catch (error) {
      console.error('Error unscheduling post:', error)
      toast.error(tToasts('failedUnschedule'))
    } finally {
      setIsUnscheduling(null)
    }
  }

  const handlePostNow = async (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (post.status !== 'scheduled' && post.status !== 'draft') {
      toast.error('Only scheduled or draft posts can be posted now')
      return
    }

    setIsPostingNow(post.id)
    try {
      // Set scheduled time to 1 minute from now
      const scheduledDateTime = new Date()
      scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          scheduledFor: scheduledDateTime.toISOString(),
          status: post.status === 'draft' ? 'scheduled' : undefined,
          userId: user.uid
        })
      })

      const data = await response.json()
      if (response.ok && data.success) {
        toast.success(tToasts('postScheduledForNow'))
        window.location.reload()
      } else {
        toast.error(data.error || tToasts('failedPostNow'))
      }
    } catch (error) {
      console.error('Error posting now:', error)
      toast.error(tToasts('failedPostNow'))
    } finally {
      setIsPostingNow(null)
    }
  }

  const handleRetry = (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    if (onEditPost) {
      onEditPost(post)
    }
  }

  const handleViewPublished = (e: React.MouseEvent, post: ScheduledPost) => {
    e.stopPropagation()
    // Get the first published URL from any platform
    const platforms = getPostPlatforms(post, socialAccounts)
    for (const platform of platforms) {
      const account = socialAccounts.find(acc => acc.platform === platform && acc.isActive)
      if (account) {
        const publishedUrl = getPublishedUrl(post, platform, account)
        if (publishedUrl) {
          window.open(publishedUrl, '_blank')
          return
        }
      }
    }
    toast.error(tToasts('noPublishedUrl'))
  }

  const hasPublishedUrl = (post: ScheduledPost): boolean => {
    const platforms = getPostPlatforms(post, socialAccounts)
    for (const platform of platforms) {
      const account = socialAccounts.find(acc => acc.platform === platform && acc.isActive)
      if (account) {
        const publishedUrl = getPublishedUrl(post, platform, account)
        if (publishedUrl) return true
      }
    }
    return false
  }

  return (
    <>
    <Card className="border-palette-cream/10 dark:border-palette-cream/10 bg-[#2a2a2a] dark:bg-[#2a2a2a] shadow-sm">
      {(title || showCheckboxes) && (
        <CardHeader className="border-b border-palette-cream/10 dark:border-palette-cream/10 bg-[#2a2a2a] dark:bg-[#2a2a2a]">
          <div className="flex items-center justify-between">
            {title && (
              <CardTitle className="text-lg font-semibold text-palette-cream dark:text-palette-cream">
                {title}
              </CardTitle>
            )}
            {showCheckboxes && onSelectAll && (
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={onSelectAll}
                />
                <span className="text-sm text-palette-cream/70 dark:text-palette-cream/70 font-medium">Select All</span>
              </div>
            )}
          </div>
        </CardHeader>
      )}
      <CardContent className="p-0">
        <div className="divide-y divide-palette-cream/10 dark:divide-palette-cream/10">
          {posts.map((post, index) => {
            const campaign = campaigns.find(c => c.id === post.campaignId)
            const isSelected = selectedPosts.has(post.id)
            
            return (
              <div
                key={post.id}
                className={`group relative p-5 transition-all duration-200 ${
                  isSelected 
                    ? 'bg-[#ff6d1f]/10 border-l-4 border-[#ff6d1f] dark:bg-[#ff6d1f]/10 dark:border-[#ff6d1f]' 
                    : 'hover:bg-gray-50 dark:hover:bg-[#222222] border-l-4 border-transparent'
                } ${index === 0 ? 'rounded-t-lg' : ''} ${index === posts.length - 1 ? 'rounded-b-lg' : ''}`}
              >
                <div className="flex items-start gap-4">
                  {showCheckboxes && onSelectPost && (
                    <div className="pt-1">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={(checked) => onSelectPost(post.id, !!checked)}
                        className="transition-all"
                      />
                    </div>
                  )}
                  
                  <div 
                    className={`flex-1 cursor-pointer min-w-0 ${!showCheckboxes ? 'ml-0' : ''}`}
                    onClick={() => onPostClick?.(post)}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-3 flex-wrap">
                          <div className={`flex items-center gap-2 text-sm font-semibold ${getPostStatusTextColor(post)}`}>
                            <div className={`p-1.5 rounded-md ${
                              post.status === 'draft' 
                                ? 'bg-[#2a2a2a] text-palette-cream/70 dark:bg-[#2a2a2a] dark:text-palette-cream/70' 
                                : 'bg-[#ff6d1f]/10 text-[#ff6d1f] dark:bg-[#ff6d1f]/10 dark:text-[#ff6d1f]'
                            }`}>
                              {post.status === 'draft' ? (
                                <Clock className="h-3.5 w-3.5" />
                              ) : (
                                <Calendar className="h-3.5 w-3.5" />
                              )}
                            </div>
                            <span className="text-palette-cream dark:text-palette-cream">{getPostDateDisplay(post)}</span>
                          </div>
                          {post.status === 'scheduled' && post.scheduledFor > new Date() && (
                            <Badge className={`text-xs font-medium px-2.5 py-1 ${POST_STATUS_COLORS.scheduled.full}`}>
                              <Clock className="h-3 w-3 mr-1.5" />
                              Scheduled
                            </Badge>
                          )}
                          {post.status === 'published' && (
                            <Badge className={`text-xs font-medium px-2.5 py-1 ${POST_STATUS_COLORS.published.full}`}>
                              <CheckCircle2 className="h-3 w-3 mr-1.5" />
                              Published
                            </Badge>
                          )}
                          {post.status === 'draft' && (
                            <Badge className={`text-xs font-medium px-2.5 py-1 ${POST_STATUS_COLORS.draft.full}`}>
                              <FileText className="h-3 w-3 mr-1.5" />
                              Draft
                            </Badge>
                          )}
                          {post.status === 'failed' && (
                            <Badge className={`text-xs font-medium px-2.5 py-1 ${POST_STATUS_COLORS.failed.full}`}>
                              <AlertCircle className="h-3 w-3 mr-1.5" />
                              Failed
                            </Badge>
                          )}
                          {post.scheduledFor <= new Date() && post.status === 'scheduled' && (
                            <Badge className={`text-xs font-medium px-2.5 py-1 ${POST_STATUS_COLORS.published.full}`}>
                              <CheckCircle2 className="h-3 w-3 mr-1.5" />
                              Published
                            </Badge>
                          )}
                          {campaign && (
                            <Badge variant="outline" className="text-xs font-medium px-2.5 py-1 bg-[#ff6d1f]/10 text-palette-cream border-palette-cream/20 hover:bg-[#ff6d1f]/20 dark:bg-[#ff6d1f]/10 dark:text-palette-cream dark:border-palette-cream/20 dark:hover:bg-[#ff6d1f]/20">
                              {campaign.name}
                            </Badge>
                          )}
                        </div>
                        {/* Planning Labels */}
                        {(post.primaryPurpose || post.postStructure || post.theme || post.toneOfVoice) && (
                          <div className="flex flex-wrap gap-1.5 mb-3">
                            {post.primaryPurpose && (
                              <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs font-medium border border-blue-200 flex items-center gap-1.5">
                                <Target className="h-3 w-3" />
                                {post.primaryPurpose}
                              </span>
                            )}
                            {post.postStructure && (
                              <span className="px-2 py-1 bg-purple-50 text-purple-700 rounded text-xs font-medium border border-purple-200 flex items-center gap-1.5">
                                <Layout className="h-3 w-3" />
                                {post.postStructure}
                              </span>
                            )}
                            {post.theme && (
                              <span className="px-2 py-1 bg-green-50 text-green-700 rounded text-xs font-medium border border-green-200 flex items-center gap-1.5">
                                <Palette className="h-3 w-3" />
                                {post.theme}
                              </span>
                            )}
                            {post.toneOfVoice && (
                              <span className="px-2 py-1 bg-orange-50 text-orange-700 rounded text-xs font-medium border border-orange-200 flex items-center gap-1.5">
                                <MessageSquare className="h-3 w-3" />
                                {post.toneOfVoice}
                              </span>
                            )}
                          </div>
                        )}
                        <p className={`mb-3 text-base leading-relaxed line-clamp-3 text-palette-cream dark:text-palette-cream`}>
                          {renderBoldText(post.content.text)}
                        </p>
                        <div className="flex items-center gap-4 flex-wrap">
                          {/* Platform Icons - Always show if platforms exist */}
                          {(() => {
                            const uniquePlatforms = getPostPlatforms(post, socialAccounts)
                            if (uniquePlatforms.length === 0) {
                              return (
                                <Badge
                                  variant="outline"
                                  className="text-xs font-medium px-2 py-0.5 border bg-gray-50 text-gray-500 border-gray-200"
                                >
                                  No platforms
                                </Badge>
                              )
                            }
                            
                            return uniquePlatforms.map((platform, index) => {
                              const logoPath = getPlatformLogo(platform)
                              const displayName = getPlatformDisplayName(platform)
                              const platformStatus = getPlatformStatus(post, platform)
                              
                              return (
                                <div
                                  key={platform}
                                  className="flex flex-col items-center justify-center flex-shrink-0 gap-1"
                                  title={displayName}
                                >
                                  {logoPath ? (
                                    <div className="w-4 h-4 flex items-center justify-center">
                                      <Image
                                        src={logoPath}
                                        alt={displayName}
                                        width={16}
                                        height={16}
                                        className="object-contain w-full h-full"
                                      />
                                    </div>
                                  ) : (
                                    <span className="text-xs font-semibold text-gray-600">{platform}</span>
                                  )}
                                  {platformStatus && (
                                    <div
                                      className={`w-2 h-2 rounded-full animate-flash-ball ${
                                        platformStatus === 'success' ? 'bg-green-500' : 'bg-red-500'
                                      }`}
                                      style={{
                                        animationDelay: `${index * 0.15}s`
                                      }}
                                      title={platformStatus === 'success' ? `${displayName}: Published successfully` : `${displayName}: Failed to publish`}
                                    />
                                  )}
                                </div>
                              )
                            })
                          })()}
                          {/* Media Indicator */}
                          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
                            <Badge
                              variant="outline"
                              onClick={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                handleMediaClick(e, post.content.mediaUrls!)
                              }}
                              className="text-xs font-medium px-2 py-0.5 border bg-gray-50 text-gray-700 border-gray-200 cursor-pointer hover:bg-gray-100 transition-colors"
                            >
                              <ImageIcon className="h-3 w-3 mr-1" />
                              {post.content.mediaUrls.length} {post.content.mediaUrls.length === 1 ? 'media' : 'media'}
                            </Badge>
                          )}
                          {/* Hashtags Indicator */}
                          {post.content.hashtags && post.content.hashtags.length > 0 && (
                            <Badge
                              variant="outline"
                              className="text-xs font-medium px-2 py-0.5 border bg-purple-50 text-purple-700 border-purple-200"
                            >
                              <Hash className="h-3 w-3 mr-1" />
                              {post.content.hashtags.length} {post.content.hashtags.length === 1 ? 'hashtag' : 'hashtags'}
                            </Badge>
                          )}
                          {/* Mentions Indicator */}
                          {post.content.mentions && post.content.mentions.length > 0 && (
                            <Badge
                              variant="outline"
                              className="text-xs font-medium px-2 py-0.5 border bg-cyan-50 text-cyan-700 border-cyan-200"
                            >
                              <span className="mr-1">@</span>
                              {post.content.mentions.length} {post.content.mentions.length === 1 ? 'mention' : 'mentions'}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {showActions && (
                    <div className="flex-shrink-0">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-9 w-9 p-0 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-[#2a2a2a]/50 dark:hover:bg-[#2a2a2a]/50 rounded-md"
                          >
                            <MoreHorizontal className="h-4 w-4 text-palette-cream/70 dark:text-palette-cream/70" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-[#2a2a2a] border-palette-cream/10 dark:bg-[#2a2a2a] dark:border-palette-cream/10 shadow-lg">
                          {/* View Published Post - for published posts */}
                          {post.status === 'published' && hasPublishedUrl(post) && (
                            <DropdownMenuItem 
                              onClick={(e) => handleViewPublished(e, post)}
                              className="cursor-pointer"
                            >
                              <ExternalLink className="h-4 w-4 mr-2" />
                              View Published Post
                            </DropdownMenuItem>
                          )}
                          
                          {/* Post Now - for scheduled and draft posts */}
                          {(post.status === 'scheduled' || post.status === 'draft') && (
                            <DropdownMenuItem 
                              onClick={(e) => handlePostNow(e, post)}
                              disabled={isPostingNow === post.id}
                              className="cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Send className="h-4 w-4 mr-2" />
                              {isPostingNow === post.id ? 'Posting Now...' : 'Post Now'}
                            </DropdownMenuItem>
                          )}
                          
                          {/* Move to Draft - for scheduled posts */}
                          {post.status === 'scheduled' && (
                            <DropdownMenuItem 
                              onClick={(e) => handleUnschedule(e, post)}
                              disabled={isUnscheduling === post.id}
                              className="cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <FileText className="h-4 w-4 mr-2" />
                              {isUnscheduling === post.id ? 'Moving to Draft...' : 'Move to Draft'}
                            </DropdownMenuItem>
                          )}
                          
                          {/* Retry - for failed posts */}
                          {post.status === 'failed' && onEditPost && (
                            <DropdownMenuItem 
                              onClick={(e) => handleRetry(e, post)}
                              className="cursor-pointer"
                            >
                              <RotateCw className="h-4 w-4 mr-2" />
                              Retry/Edit Post
                            </DropdownMenuItem>
                          )}
                          
                          {/* Edit - for draft, scheduled, and failed posts */}
                          {onEditPost && (
                            <DropdownMenuItem 
                              onClick={(e) => {
                                e.stopPropagation()
                                if (canEditOrDeletePost(post)) {
                                  onEditPost(post)
                                }
                              }}
                              disabled={!canEditOrDeletePost(post)}
                              className="cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Edit className="h-4 w-4 mr-2" />
                              {canEditOrDeletePost(post) ? 'View/Edit Post' : 'Cannot edit published posts'}
                            </DropdownMenuItem>
                          )}
                          
                          {/* Delete - for draft, scheduled, and failed posts */}
                          {onDeletePost && (
                            <DropdownMenuItem 
                              onClick={(e) => {
                                e.stopPropagation()
                                if (canEditOrDeletePost(post)) {
                                  onDeletePost(post)
                                }
                              }}
                              disabled={!canEditOrDeletePost(post)}
                              className="text-red-600 cursor-pointer focus:text-red-600 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              {canEditOrDeletePost(post) ? 'Delete Post' : 'Cannot delete published posts'}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
    
    {/* Media Preview Dialog - rendered outside Card to avoid overflow issues */}
    {previewMedia && (
      <MediaPreviewDialog
        mediaUrls={previewMedia.urls}
        initialIndex={previewMedia.initialIndex}
        open={!!previewMedia}
        onOpenChange={(open) => !open && setPreviewMedia(null)}
      />
    )}
    </>
  )
}

