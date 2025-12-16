'use client'

import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { ScheduledPost, Campaign, SocialAccount } from '@/types/database'
import { 
  Calendar, 
  Clock, 
  FileText, 
  Image as ImageIcon,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock as ClockIcon,
  ExternalLink
} from 'lucide-react'
import { getPostPlatformAccounts, getPlatformStatus, getPublishedUrl } from '@/components/posts/shared/table-utils'
import { POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import { getImageUrl } from '@/lib/image-utils'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { MediaPreviewDialog } from './media-preview-dialog'

interface PostDetailsModalProps {
  post: ScheduledPost | null
  campaign?: Campaign
  socialAccounts?: SocialAccount[]
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function PostDetailsModal({ 
  post, 
  campaign, 
  socialAccounts = [],
  open, 
  onOpenChange
}: PostDetailsModalProps) {
  const [previewMedia, setPreviewMedia] = useState<{ urls: string[]; initialIndex: number } | null>(null)

  if (!post) return null

  const handleMediaClick = (e: React.MouseEvent, mediaUrls: string[], clickedIndex: number) => {
    e.stopPropagation()
    if (mediaUrls && mediaUrls.length > 0) {
      setPreviewMedia({ urls: mediaUrls, initialIndex: Math.min(clickedIndex, mediaUrls.length - 1) })
    }
  }

  const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
  const scheduledDate = post.scheduledFor.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
  const scheduledTime = post.scheduledFor.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  })
  const createdDate = post.createdAt ? post.createdAt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : 'N/A'
  const updatedDate = post.updatedAt ? post.updatedAt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : 'N/A'
  const publishedDate = post.publishedAt ? post.publishedAt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) : null

  const getStatusIcon = (status: string) => {
    const statusColors = POST_STATUS_COLORS[status as PostStatus] || POST_STATUS_COLORS.draft
    const iconClass = `h-3.5 w-3.5 ${statusColors.icon}`
    
    switch (status) {
      case 'published':
      case 'success':
        return <CheckCircle2 className={iconClass} />
      case 'failed':
        return <XCircle className={iconClass} />
      case 'scheduled':
        return <ClockIcon className={iconClass} />
      case 'draft':
        return <AlertCircle className={iconClass} />
      default:
        return <AlertCircle className={iconClass} />
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-4xl sm:!max-w-4xl w-[90vw] max-h-[90vh] overflow-y-auto bg-gradient-to-br from-white to-gray-50 border-gray-300 p-0">
        <DialogHeader className="px-6 pt-6 pb-3 border-b border-gray-200 bg-white/80 backdrop-blur">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl font-bold text-palette-navy flex items-center gap-3">
              <FileText className="h-5 w-5 text-palette-navy" />
              Post Details
            </DialogTitle>
            <Badge 
              variant="outline" 
              className={`${POST_STATUS_COLORS[post.status as PostStatus]?.full || POST_STATUS_COLORS.draft.full}`}
            >
              <span className="flex items-center gap-1.5">
                {getStatusIcon(post.status)}
                <span className="capitalize text-xs font-semibold">{post.status}</span>
              </span>
            </Badge>
          </div>
          {campaign && (
            <Badge variant="outline" className="text-xs px-2.5 py-0.5 bg-purple-50 text-purple-700 border-purple-200 w-fit mt-2">
              {campaign.name}
            </Badge>
          )}
        </DialogHeader>

        <div className="px-6 py-4 space-y-4">
          {/* Content Section */}
          <div className="bg-white rounded-lg p-4 shadow-sm border border-gray-200">
            <p className="text-gray-800 text-sm leading-relaxed whitespace-pre-wrap">{post.content.text}</p>
            
            {(post.content.hashtags && post.content.hashtags.length > 0) || (post.content.mentions && post.content.mentions.length > 0) ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {post.content.hashtags?.map((tag, idx) => (
                  <Badge key={idx} variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs px-2 py-0.5">
                    #{tag}
                  </Badge>
                ))}
                {post.content.mentions?.map((mention, idx) => (
                  <Badge key={idx} variant="outline" className="bg-purple-50 text-purple-700 border-purple-200 text-xs px-2 py-0.5">
                    @{mention}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          {/* Media Section */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <ImageIcon className="h-4 w-4 text-palette-navy" />
                <h3 className="text-sm font-semibold text-palette-navy">Media ({post.content.mediaUrls.length})</h3>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {post.content.mediaUrls.map((url, idx) => {
                  // Determine if it's an image or video based on file extension or content type
                  // Firebase Storage URLs might not have extensions, so check URL pattern
                  const hasVideoExt = /\.(mp4|mov|avi|webm)$/i.test(url)
                  const hasImageExt = /\.(jpg|jpeg|png|gif|webp)$/i.test(url)
                  const isVideo = hasVideoExt || /video\//i.test(url)
                  // Default to image if no clear video extension
                  const isImage = !isVideo && (hasImageExt || url.includes('generated-image') || url.includes('firebasestorage'))
                  
                  // Always use getImageUrl for Firebase Storage URLs (it handles proxying)
                  const imageUrl = getImageUrl(url) || url

                  return (
                    <div 
                      key={idx} 
                      className="relative aspect-video rounded-lg overflow-hidden border border-gray-200 bg-gray-50 shadow-sm hover:shadow-md transition-shadow cursor-pointer"
                      onClick={(e) => handleMediaClick(e, post.content.mediaUrls || [], idx)}
                    >
                      {isImage ? (
                        // Use regular img tag for proxied Firebase Storage URLs to avoid Next.js Image optimization issues
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt={`Media ${idx + 1}`}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            const target = e.target as HTMLImageElement
                            target.style.display = 'none'
                            // Show fallback
                            const parent = target.parentElement
                            if (parent && !parent.querySelector('.fallback-message')) {
                              const fallback = document.createElement('div')
                              fallback.className = 'fallback-message w-full h-full flex items-center justify-center bg-gray-100'
                              fallback.innerHTML = '<span class="text-gray-400 text-xs">Failed to load</span>'
                              parent.appendChild(fallback)
                            }
                          }}
                        />
                      ) : isVideo ? (
                        <video
                          src={url}
                          controls
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gray-100">
                          <span className="text-gray-400 text-xs">Media {idx + 1}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Schedule & Platforms Grid */}
          <div className="grid grid-cols-2 gap-4">
            {/* Schedule Section */}
            <div className="bg-white rounded-lg p-3 shadow-sm border border-gray-200">
              <div className="flex items-center gap-2 mb-2">
                <h3 className="text-sm font-semibold text-palette-navy">Schedule</h3>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 font-medium flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    Date:
                  </span>
                  <span className="text-gray-900 font-semibold">{scheduledDate}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 font-medium flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    Time:
                  </span>
                  <span className="text-gray-900 font-semibold">{scheduledTime}</span>
                </div>
              </div>
            </div>

            {/* Metadata Section */}
            <div className="bg-white rounded-lg p-3 shadow-sm border border-gray-200">
              <h3 className="text-sm font-semibold text-palette-navy mb-2">Metadata</h3>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Created:</span>
                  <span className="text-gray-800 text-right">{createdDate}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-600">Updated:</span>
                  <span className="text-gray-800 text-right">{updatedDate}</span>
                </div>
                {publishedDate && (
                  <div className="flex justify-between items-center">
                    <span className="text-gray-600">Published:</span>
                    <span className="text-gray-800 text-right">{publishedDate}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Platforms Section */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-sm font-semibold text-palette-navy">Platforms ({platformAccounts.length})</h3>
            </div>
            <div className="space-y-2">
              {platformAccounts.length > 0 ? (
                platformAccounts.map(({ platform, account }, idx) => {
                  const platformStatus = getPlatformStatus(post, platform)
                  const statusColors = POST_STATUS_COLORS[platformStatus as PostStatus] || POST_STATUS_COLORS.draft
                  const publishedUrl = getPublishedUrl(post, platform, account)
                  const platformLogo = getPlatformLogo(platform)
                  const platformDisplayName = getPlatformDisplayName(platform)

                  return (
                    <div 
                      key={idx} 
                      className="flex items-center justify-between p-2.5 bg-white hover:bg-gray-50 rounded-lg border border-gray-200 shadow-sm transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        {/* Platform Avatar with Logo */}
                        <div className="relative w-9 h-9 rounded-full bg-white border-2 border-gray-200 shadow-sm overflow-hidden flex items-center justify-center">
                          {account?.profileImageUrl ? (
                            // Show account profile picture if available
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={account.profileImageUrl}
                              alt={account.accountName || account.accountHandle || platformDisplayName}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                // Fallback to platform logo if profile pic fails
                                const target = e.target as HTMLImageElement
                                if (platformLogo) {
                                  target.src = platformLogo
                                  target.className = "w-5 h-5 object-contain"
                                }
                              }}
                            />
                          ) : platformLogo ? (
                            // Show platform logo if no profile picture
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={platformLogo}
                              alt={platformDisplayName}
                              className="w-5 h-5 object-contain"
                            />
                          ) : (
                            <span className="text-xs font-semibold text-gray-600">
                              {platform.charAt(0).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{platformDisplayName}</p>
                          {account && (
                            <p className="text-xs text-gray-600">@{account.accountHandle || account.accountName}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge 
                          variant="outline" 
                          className={`${statusColors.full} text-xs px-2 py-0.5 font-semibold`}
                        >
                          <span className="flex items-center gap-1">
                            {getStatusIcon(platformStatus)}
                            <span className="capitalize">{platformStatus}</span>
                          </span>
                        </Badge>
                        {publishedUrl && (
                          <a
                            href={publishedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  )
                })
              ) : (
                <p className="text-xs text-gray-500 text-center py-4 bg-gray-50 rounded-lg">No platforms assigned</p>
              )}
            </div>
          </div>

          {/* Error Message */}
          {post.errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg shadow-sm">
              <p className="text-xs text-red-800 font-semibold mb-1">Error</p>
              <p className="text-xs text-red-700">{post.errorMessage}</p>
            </div>
          )}

          {/* Planning Details */}
          {(post.primaryPurpose || post.postStructure || post.theme || post.toneOfVoice) && (
            <div className="bg-white rounded-lg p-3 shadow-sm border border-gray-200">
              <h3 className="text-sm font-semibold text-palette-navy mb-2">Planning Details</h3>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {post.primaryPurpose && (
                  <>
                    <span className="text-gray-600">Purpose:</span>
                    <span className="text-gray-800">{post.primaryPurpose}</span>
                  </>
                )}
                {post.postStructure && (
                  <>
                    <span className="text-gray-600">Structure:</span>
                    <span className="text-gray-800">{post.postStructure}</span>
                  </>
                )}
                {post.theme && (
                  <>
                    <span className="text-gray-600">Theme:</span>
                    <span className="text-gray-800">{post.theme}</span>
                  </>
                )}
                {post.toneOfVoice && (
                  <>
                    <span className="text-gray-600">Tone:</span>
                    <span className="text-gray-800">{post.toneOfVoice}</span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>

      {/* Media Preview Dialog */}
      {previewMedia && (
        <MediaPreviewDialog
          mediaUrls={previewMedia.urls}
          initialIndex={previewMedia.initialIndex}
          open={!!previewMedia}
          onOpenChange={(open) => !open && setPreviewMedia(null)}
        />
      )}
    </Dialog>
  )
}
