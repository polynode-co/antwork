'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { Globe, MoreHorizontal, ThumbsUp, MessageCircle, Share2, Loader2, Plus, Search, Home, Users, Video, ShoppingBag, Bell, Menu } from 'lucide-react'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { getImageUrl } from '@/lib/image-utils'

interface LinkMetadata {
  title?: string
  description?: string
  image?: string
  url: string
  siteName?: string
}

// Extract URLs from text content
function extractUrls(text: string): string[] {
  const urlRegex = /(https?:\/\/[^\s]+)/g
  const matches = text.match(urlRegex)
  return matches || []
}

// Get domain from URL
function getDomain(url: string): string {
  try {
    const urlObj = new URL(url)
    return urlObj.hostname.replace('www.', '')
  } catch {
    return url
  }
}

// Get site name from domain
function getSiteName(domain: string): string {
  const parts = domain.split('.')
  if (parts.length >= 2) {
    return parts[parts.length - 2].charAt(0).toUpperCase() + parts[parts.length - 2].slice(1)
  }
  return domain
}

interface FacebookPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export const FacebookPreview = React.memo(function FacebookPreview({ post, account, mediaTypes, theme = 'light' }: FacebookPreviewProps) {
  const mockContent = getMockContent('facebook')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = React.useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  const userName = account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  
  // Deduplicate video and image URLs to prevent duplicate rendering
  const uniqueVideoUrls = React.useMemo(() => {
    const seen = new Set<string>()
    return videoUrls.filter(url => {
      if (seen.has(url)) {
        return false
      }
      seen.add(url)
      return true
    })
  }, [videoUrls])
  
  const uniqueImageUrls = React.useMemo(() => {
    const seen = new Set<string>()
    return imageUrls.filter(url => {
      if (seen.has(url)) {
        return false
      }
      seen.add(url)
      return true
    })
  }, [imageUrls])
  
  const hasVideos = uniqueVideoUrls.length > 0
  const hasImages = uniqueImageUrls.length > 0
  const hasMedia = hasVideos || hasImages
  
  // Create combined media array preserving original order
  // Check videoUrls first (useVideoHandling is the source of truth), then imageUrls
  const combinedMedia: Array<{ url: string; type: 'image' | 'video'; index: number }> = React.useMemo(() => {
    const seen = new Set<string>()
    const result: Array<{ url: string; type: 'image' | 'video'; index: number }> = []
    
    mediaUrls.forEach((url, index) => {
      // Skip duplicates
      if (seen.has(url)) {
        return
      }
      seen.add(url)
      
      // Check if it's a video first (useVideoHandling is the source of truth)
      if (uniqueVideoUrls.includes(url)) {
        result.push({ url, type: 'video', index })
      } else if (uniqueImageUrls.includes(url)) {
        result.push({ url, type: 'image', index })
      }
    })
    
    return result
  }, [mediaUrls, uniqueVideoUrls, uniqueImageUrls])
  
  // Extract URLs from content - only use the last URL for link preview
  const allUrls = extractUrls(displayContent)
  const lastUrl = allUrls.length > 0 ? allUrls[allUrls.length - 1] : null
  const hasLinks = !!lastUrl

  // State for link metadata
  const [linkMetadata, setLinkMetadata] = useState<LinkMetadata | null>(null)
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(false)
  const [imageError, setImageError] = useState(false)

  // Fetch link metadata when lastUrl changes (only if no media is attached)
  useEffect(() => {
    // Don't fetch link metadata if media is attached - media takes precedence
    if (!lastUrl || hasMedia) {
      setLinkMetadata(null)
      setIsLoadingMetadata(false)
      setImageError(false)
      return
    }

    setIsLoadingMetadata(true)
    setImageError(false)

    fetch(`/api/link/metadata?url=${encodeURIComponent(lastUrl)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Failed to fetch metadata')
        }
        const data = await res.json()
        setLinkMetadata(data)
      })
      .catch((error) => {
        console.error('Error fetching link metadata:', error)
        // Fallback to basic domain info
        const domain = getDomain(lastUrl)
        const siteName = getSiteName(domain)
        setLinkMetadata({
          url: lastUrl,
          siteName,
        })
      })
      .finally(() => {
        setIsLoadingMetadata(false)
      })
  }, [lastUrl, hasMedia])
  
  const isDark = theme === 'dark'

  // Format date like "January 30"
  const formatFacebookDate = (date: Date) => {
    return date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
    })
  }

  const displayDate = post.scheduledFor ? formatFacebookDate(post.scheduledFor) : 'Just now'

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} flex flex-col h-full`}>
      {/* Facebook Header */}
      <div className={`px-4 py-3 flex items-center justify-between border-b flex-shrink-0 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
        <Image 
          src="/facebook-logo-text.png" 
          alt="Facebook" 
          width={120} 
          height={28}
          className="h-7 w-auto"
        />
        <div className="flex items-center gap-3">
          <button className={`p-2 rounded-full ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
            <Plus className={`h-5 w-5 ${isDark ? 'text-white' : 'text-black'}`} />
          </button>
          <button className={`p-2 rounded-full ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
            <Search className={`h-5 w-5 ${isDark ? 'text-white' : 'text-black'}`} />
          </button>
          <button className={`p-2 rounded-full ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
            <MessageCircle className={`h-5 w-5 ${isDark ? 'text-white' : 'text-black'}`} fill="currentColor" />
          </button>
        </div>
      </div>

      {/* What's on your mind section */}
      <div className={`px-4 py-3 border-b flex-shrink-0 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
        <div className="flex items-center gap-2">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className={`flex-1 rounded-full px-4 py-2 ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
            <span className={`text-[15px] ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>What&apos;s on your mind?</span>
          </div>
          <button className={`p-2 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            <Image src="/facebook-logo.svg" alt="" width={20} height={20} className="opacity-40" />
          </button>
        </div>
      </div>

      {/* Create Story/Reel Section */}
      <div className={`px-3 py-3 border-b flex gap-2 overflow-x-auto flex-shrink-0 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
        {/* Create Story */}
        <div className="flex-shrink-0 w-28 h-36 rounded-xl overflow-hidden bg-gradient-to-br from-blue-500 to-blue-600 flex flex-col items-center justify-center text-white cursor-pointer">
          <div className="w-10 h-10 bg-white/30 rounded-lg flex items-center justify-center mb-2">
            <svg className="w-6 h-6" fill="white" viewBox="0 0 24 24">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z"/>
            </svg>
          </div>
          <span className="text-xs font-semibold text-center px-2">Create<br/>story</span>
        </div>
        
        {/* Create Reel */}
        <div className="flex-shrink-0 w-28 h-36 rounded-xl overflow-hidden bg-gradient-to-br from-pink-500 via-pink-500 to-orange-500 flex flex-col items-center justify-center text-white cursor-pointer">
          <div className="w-10 h-10 bg-white/30 rounded-lg flex items-center justify-center mb-2">
            <Video className="w-6 h-6" fill="white" />
          </div>
          <span className="text-xs font-semibold text-center px-2">Create reel</span>
        </div>

        {/* Placeholder reels */}
        <div className="flex-shrink-0 w-28 h-36 rounded-xl overflow-hidden bg-gray-200 relative">
          <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-500">Reels</div>
        </div>
      </div>

      {/* User's Post */}
      <div className="flex-shrink-0">
        {/* Post Header and Text - with padding */}
        <div className="px-4 pt-4">
          <div className="flex gap-3 mb-3">
            <Avatar className="w-10 h-10">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-palette-navy text-white">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className={`font-semibold text-[15px] leading-tight mb-0.5 ${isDark ? 'text-white' : 'text-black'}`}>{userName}</div>
              <div className="flex items-center gap-1">
                <span className={`text-[13px] ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>{displayDate}</span>
                <Globe className={`h-3 w-3 ${isDark ? 'text-gray-400' : 'text-gray-600'}`} />
              </div>
            </div>
            <button className={`p-1 flex-shrink-0 ${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}`}>
              <MoreHorizontal className="h-5 w-5" />
            </button>
          </div>
        
          <p className={`text-[15px] leading-[1.38] whitespace-pre-wrap break-words mb-3 ${isDark ? 'text-white' : 'text-black'}`}>
            {renderTextWithLinks(displayContent, isDark)}
          </p>

          {/* Link Preview - Only show the last URL (not when media is attached) */}
          {hasLinks && lastUrl && !hasMedia && (
            <div className={`border rounded-lg overflow-hidden mb-3 transition-colors cursor-pointer ${isDark ? 'border-gray-700 hover:bg-gray-900' : 'border-gray-200 hover:bg-gray-50'}`}>
              {isLoadingMetadata ? (
                <div className="flex items-center justify-center p-8">
                  <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                </div>
              ) : linkMetadata ? (
                <div className="flex">
                  {/* Left side - image or icon */}
                  {linkMetadata.image && !imageError ? (
                    <div className="w-32 h-32 flex-shrink-0 relative bg-gray-100">
                      <Image
                        src={`/api/image/proxy-external?url=${encodeURIComponent(linkMetadata.image)}`}
                        alt={linkMetadata.title || ''}
                        fill
                        className="object-cover"
                        sizes="128px"
                        unoptimized
                        onError={() => {
                          console.error('Image load error:', linkMetadata.image)
                          setImageError(true)
                        }}
                        onLoad={(e) => {
                          const img = e.target as HTMLImageElement
                          if (img.naturalWidth === 1 && img.naturalHeight === 1) {
                            setImageError(true)
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <div className="w-20 bg-blue-100 flex items-center justify-center flex-shrink-0">
                      <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center">
                        <span className="text-white font-semibold text-sm">
                          {(linkMetadata.siteName || getSiteName(getDomain(lastUrl))).charAt(0).toUpperCase()}
                        </span>
                      </div>
                    </div>
                  )}
                  {/* Right side - content */}
                  <div className={`flex-1 p-3 min-w-0 ${isDark ? 'bg-gray-900' : 'bg-white'}`}>
                    {linkMetadata.title && (
                      <div className={`font-semibold text-sm mb-1 line-clamp-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                        {linkMetadata.title}
                      </div>
                    )}
                    {linkMetadata.description && (
                      <div className={`text-xs mb-1 line-clamp-2 ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                        {linkMetadata.description}
                      </div>
                    )}
                    <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      {linkMetadata.siteName || getDomain(lastUrl)}
                    </div>
                  </div>
                </div>
              ) : (
                // Fallback when metadata fetch fails
                <div className="flex">
                  <div className="w-20 bg-blue-100 flex items-center justify-center flex-shrink-0">
                    <div className="w-10 h-10 bg-blue-600 rounded-full flex items-center justify-center">
                      <span className="text-white font-semibold text-sm">
                        {getSiteName(getDomain(lastUrl)).charAt(0).toUpperCase()}
                      </span>
                    </div>
                  </div>
                  <div className={`flex-1 p-3 ${isDark ? 'bg-gray-900' : 'bg-white'}`}>
                    <div className={`font-semibold text-sm mb-0.5 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                      {getSiteName(getDomain(lastUrl))}
                    </div>
                    <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{getDomain(lastUrl)}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Mixed Media (Images and Videos) */}
      {hasMedia && (() => {
        const totalMedia = combinedMedia.length
        
        // Helper function to render a single media item
        const renderMediaItem = (item: { url: string; type: 'image' | 'video'; index: number }, className: string, sizes?: string) => {
          if (item.type === 'video') {
            const videoUrl = videoSignedUrls.get(item.url) || item.url
            const isLoading = videoLoadingStates.get(item.url) ?? false
            return (
              <div className={className}>
                {isLoading ? (
                  <div className="w-full h-full flex items-center justify-center bg-black">
                    <div className="text-sm text-gray-400">Loading video...</div>
                  </div>
                ) : (
                  <video
                    src={videoUrl}
                    controls
                    className="w-full h-full object-cover"
                    preload="metadata"
                    playsInline
                  />
                )}
              </div>
            )
          } else {
            const imageUrl = getImageUrl(item.url) || item.url
            return (
              <div className={className}>
                <Image
                  src={imageUrl}
                  alt=""
                  fill
                  className="object-cover"
                  sizes={sizes || "(max-width: 600px) 500px, 500px"}
                  unoptimized
                />
              </div>
            )
          }
        }

        // Single media: full width
        if (totalMedia === 1) {
          return (
            <div className="flex-shrink-0 w-full">
              <div className="relative bg-gray-100 w-full aspect-video">
                {renderMediaItem(combinedMedia[0], "relative w-full h-full")}
              </div>
            </div>
          )
        }
        
        // Two media: side by side
        if (totalMedia === 2) {
          return (
            <div className="flex-shrink-0 w-full">
              <div className="grid grid-cols-2 gap-0.5 w-full aspect-video">
                {combinedMedia.map((item) => (
                  <React.Fragment key={`media-${item.index}`}>
                    {renderMediaItem(item, "relative bg-gray-100 w-full h-full", "(max-width: 600px) 250px, 300px")}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )
        }
        
        // Three media: large on top, 2 below side by side
        if (totalMedia === 3) {
          return (
            <div className="flex-shrink-0 w-full">
              <div className="grid grid-cols-2 gap-0.5 w-full" style={{ aspectRatio: '4/3' }}>
                <div className="relative bg-gray-100 col-span-2 w-full h-full">
                  {renderMediaItem(combinedMedia[0], "relative w-full h-full", "(max-width: 600px) 500px, 500px")}
                </div>
                {combinedMedia.slice(1, 3).map((item) => (
                  <React.Fragment key={`media-${item.index}`}>
                    {renderMediaItem(item, "relative bg-gray-100 w-full h-full", "(max-width: 600px) 250px, 300px")}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )
        }
        
        // Four media: 2x2 grid
        if (totalMedia === 4) {
          return (
            <div className="flex-shrink-0 w-full">
              <div className="grid grid-cols-2 gap-0.5 w-full aspect-square">
                {combinedMedia.map((item) => (
                  <React.Fragment key={`media-${item.index}`}>
                    {renderMediaItem(item, "relative bg-gray-100 w-full h-full", "(max-width: 600px) 250px, 300px")}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )
        }
        
        // Five media: 2 on top row, 3 on bottom row
        if (totalMedia === 5) {
          return (
            <div className="flex-shrink-0 w-full">
              <div className="grid grid-cols-6 gap-0.5 w-full" style={{ aspectRatio: '3/2' }}>
                {/* Top row: 2 media, each spans 3 columns */}
                {combinedMedia.slice(0, 2).map((item) => (
                  <React.Fragment key={`media-${item.index}`}>
                    {renderMediaItem(item, "relative bg-gray-100 col-span-3 w-full h-full", "(max-width: 600px) 300px, 300px")}
                  </React.Fragment>
                ))}
                {/* Bottom row: 3 media, each spans 2 columns */}
                {combinedMedia.slice(2, 5).map((item) => (
                  <React.Fragment key={`media-${item.index}`}>
                    {renderMediaItem(item, "relative bg-gray-100 col-span-2 w-full h-full", "(max-width: 600px) 200px, 200px")}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )
        }
        
        // Six or more media: 5 media (2+3 layout) with +N overlay on last cell
        return (
          <div className="flex-shrink-0 w-full">
            <div className="grid grid-cols-6 gap-0.5 w-full" style={{ aspectRatio: '3/2' }}>
              {/* Top row: 2 media, each spans 3 columns */}
              {combinedMedia.slice(0, 2).map((item) => (
                <React.Fragment key={`media-${item.index}`}>
                  {renderMediaItem(item, "relative bg-gray-100 col-span-3 w-full h-full", "(max-width: 600px) 300px, 300px")}
                </React.Fragment>
              ))}
              {/* Bottom row: 3 media, each spans 2 columns */}
              {combinedMedia.slice(2, 5).map((item, index) => {
                const isLast = index === 2 && totalMedia > 5
                const remainingCount = totalMedia - 5
                
                return (
                  <div key={`media-${item.index}`} className="relative bg-gray-100 col-span-2 w-full h-full">
                    {renderMediaItem(item, "relative w-full h-full", "(max-width: 600px) 200px, 200px")}
                    {isLast && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10">
                        <span className="text-white text-2xl font-semibold">
                          +{remainingCount}
                        </span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* Engagement Metrics */}
      <div className={`px-4 py-2 flex items-center justify-between text-sm ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
        <div className="flex items-center gap-1">
          <div className="flex items-center -space-x-1">
            <div className="w-[18px] h-[18px] rounded-full bg-[#1877F2] flex items-center justify-center border-2 border-white">
              <ThumbsUp className="w-2.5 h-2.5 text-white" fill="white" />
            </div>
            <div className="w-[18px] h-[18px] rounded-full bg-[#F33E58] flex items-center justify-center border-2 border-white">
              <span className="text-[10px]">❤️</span>
            </div>
            <div className="w-[18px] h-[18px] rounded-full bg-[#F7B125] flex items-center justify-center border-2 border-white">
              <span className="text-[10px]">😮</span>
            </div>
          </div>
          <span className="ml-1">11.5K</span>
        </div>
        <div className="flex items-center gap-3">
          <span>323 comments</span>
          <span>632 shares</span>
        </div>
      </div>

      <div className={`px-4 py-2 border-t flex-shrink-0 ${isDark ? 'border-gray-700 bg-black' : 'border-gray-200'}`}>
        <div className="flex items-center justify-around">
          <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
            <ThumbsUp className={`h-5 w-5 ${isDark ? 'text-gray-300' : 'text-gray-600'}`} />
            <span className={`text-sm font-medium ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>Like</span>
          </button>
          <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
            <MessageCircle className={`h-5 w-5 ${isDark ? 'text-gray-300' : 'text-gray-600'}`} />
            <span className={`text-sm font-medium ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>Comment</span>
          </button>
          <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
            <Share2 className={`h-5 w-5 ${isDark ? 'text-gray-300' : 'text-gray-600'}`} />
            <span className={`text-sm font-medium ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>Share</span>
          </button>
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-black border-t border-gray-700' : 'bg-white border-t-8 border-gray-200'}`}>
          {/* Post header and text - with padding */}
          <div className="px-4 pt-4">
            <div className="flex items-start gap-3 mb-3">
              <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
                <span className="text-white font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className={`font-semibold text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                  {mockPost.username.replace('_', ' ')}
                </div>
                <div className="flex items-center gap-1">
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{mockPost.time}</span>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>•</span>
                  <Globe className={`h-3 w-3 ${isDark ? 'text-gray-400' : 'text-gray-500'}`} />
                </div>
              </div>
            </div>
            <p className={`whitespace-pre-wrap break-words text-sm ${isDark ? 'text-gray-200' : 'text-gray-900'} mb-3`}>
              {mockPost.text}
            </p>
          </div>
          
          {/* Media - full width edge-to-edge */}
          {mockPost.imageUrl && (
            <div className="w-full mb-3">
              <div className="relative bg-gray-100 aspect-video">
                <Image
                  src={mockPost.imageUrl}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 600px) 100vw, 500px"
                />
              </div>
            </div>
          )}
          {mockPost.videoUrl && (
            <div className="w-full mb-3">
              <div className="relative bg-gray-100 aspect-video">
                <video
                  src={mockPost.videoUrl}
                  className="w-full h-full object-cover"
                  loop
                  muted
                  playsInline
                />
              </div>
            </div>
          )}
          
          {/* Engagement Metrics - with padding */}
          <div className="px-4">
            <div className={`py-2 flex items-center justify-between text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              <div className="flex items-center gap-1">
                <div className="flex items-center -space-x-1">
                  <div className="w-[16px] h-[16px] rounded-full bg-[#1877F2] flex items-center justify-center">
                    <ThumbsUp className="w-2 h-2 text-white" fill="white" />
                  </div>
                  <div className="w-[16px] h-[16px] rounded-full bg-[#F33E58] flex items-center justify-center">
                    <span className="text-[8px]">❤️</span>
                  </div>
                </div>
                <span className="ml-1">{Math.floor(Math.random() * 5000) + 1000}</span>
              </div>
              <span>{Math.floor(Math.random() * 200) + 1} comment{Math.floor(Math.random() * 200) + 1 > 1 ? 's' : ''}</span>
            </div>
            
            <div className={`flex items-center justify-around border-t pt-2 pb-3 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
              <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
                <ThumbsUp className="h-5 w-5" />
                <span className="text-sm font-medium">Like</span>
              </button>
              <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
                <MessageCircle className="h-5 w-5" />
                <span className="text-sm font-medium">Comment</span>
              </button>
              <button className={`flex items-center gap-2 py-1 px-3 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-600'}`}>
                <Share2 className="h-5 w-5" />
                <span className="text-sm font-medium">Share</span>
              </button>
            </div>
          </div>
        </div>
      ))}

      {/* Bottom Navigation - Fixed */}
      <div className={`border-t flex items-center justify-around py-2 flex-shrink-0 sticky z-30 ${isDark ? 'border-gray-700 bg-black' : 'border-gray-200 bg-white'}`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
        <button className="flex flex-col items-center gap-1 p-2">
          <Home className={`h-6 w-6 ${isDark ? 'text-blue-500' : 'text-blue-600'}`} fill="currentColor" />
        </button>
        <button className={`flex flex-col items-center gap-1 p-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <Users className="h-6 w-6" />
        </button>
        <button className={`flex flex-col items-center gap-1 p-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <Video className="h-6 w-6" />
        </button>
        <button className={`flex flex-col items-center gap-1 p-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <ShoppingBag className="h-6 w-6" />
        </button>
        <button className={`flex flex-col items-center gap-1 p-2 relative ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <Bell className="h-6 w-6" />
          <span className="absolute top-1 right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">6</span>
        </button>
        <button className={`flex flex-col items-center gap-1 p-2 relative ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
          <Menu className="h-6 w-6" />
          <span className="absolute top-1 right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">9+</span>
        </button>
      </div>
    </div>
  )
})
