'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Share2, ArrowUp, ArrowDown, MoreHorizontal, Loader2, Menu, Search, Bell, Home, Plus } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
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

interface RedditPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export function RedditPreview({ post, account, mediaTypes, theme = 'light' }: RedditPreviewProps) {
  const mockContent = getMockContent('reddit')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('title' in mockContent && 'body' in mockContent ? `${mockContent.title}\n\n${mockContent.body}` : '')
  const mediaUrls = post.content?.mediaUrls || []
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
  const hasImages = uniqueImageUrls.length > 0 && !hasVideos
  const hasMedia = hasVideos || hasImages
  
  const isDark = theme === 'dark'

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

    fetch(`/api/public/link/metadata?url=${encodeURIComponent(lastUrl)}`)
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

  // Extract title and body from content
  // If content has multiple lines and first line is short, treat it as title
  const contentLines = displayContent.split('\n').filter(line => line.trim())
  const firstLine = contentLines[0] || ''
  const hasTitle = contentLines.length > 1 && firstLine.length > 0 && firstLine.length < 200
  
  // Always show something - if no title/body split, show all as title
  const title = hasTitle ? firstLine : (displayContent || 'Your post content will appear here')
  const body = hasTitle ? contentLines.slice(1).join('\n') : ''

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} flex flex-col h-full`}>
      {/* Reddit Header */}
      <div className={`flex items-center justify-between px-4 py-3 ${isDark ? 'bg-black' : 'bg-white'}`}>
        <div className="flex items-center gap-3">
          <Menu className={`w-6 h-6 ${isDark ? 'text-white' : 'text-gray-900'}`} />
          <div className="flex items-center gap-2">
            <span className="text-[#FF4500] font-bold text-xl">reddit</span>
            <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="currentColor">
              <path d="M6 0L7.5 4.5H12L8.25 7.5L9.75 12L6 9L2.25 12L3.75 7.5L0 4.5H4.5L6 0Z" />
            </svg>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <Search className={`w-6 h-6 ${isDark ? 'text-white' : 'text-gray-900'}`} />
          <div className="relative">
            <Avatar className="w-8 h-8">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-blue-500 text-white text-xs">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="absolute -top-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-black"></div>
          </div>
        </div>
      </div>

      {/* Feed Content - Scrollable */}
      <div className="flex-1 overflow-y-auto">
      <div className={`px-4 py-3 ${isDark ? 'bg-black' : 'bg-white'}`}>
        {/* Post Header - Subreddit info */}
        <div className="flex items-center gap-2 mb-3">
          <Avatar className="w-6 h-6 flex-shrink-0">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-blue-500 text-white text-[10px] font-bold">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className={`text-sm font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>r/community</span>
          <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>4h</span>
          <div className="ml-auto">
            <button className={`p-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Title */}
        <h2 className={`text-lg font-bold mb-2 leading-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>
          {title}
        </h2>

        {/* Body Text */}
        {body && (
          <div className={`text-[15px] whitespace-pre-wrap break-words mb-3 leading-relaxed ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            {renderTextWithLinks(body, isDark)}
          </div>
        )}

        {/* Link Preview - Only show the last URL (not when media is attached) */}
        {hasLinks && lastUrl && !hasMedia && (
          <div className={`border rounded-lg overflow-hidden mb-3 transition-colors cursor-pointer ${isDark ? 'border-gray-700 hover:border-gray-600' : 'border-gray-300 hover:border-gray-400'}`}>
            {isLoadingMetadata ? (
              <div className="flex items-center justify-center p-8">
                <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
              </div>
            ) : linkMetadata ? (
              <div>
                {/* Image at top if available */}
                {linkMetadata.image && !imageError && (
                  <div className="relative w-full aspect-video bg-gray-100">
                    <Image
                      src={`/api/public/image/proxy-external?url=${encodeURIComponent(linkMetadata.image)}`}
                      alt={linkMetadata.title || ''}
                      fill
                      className="object-cover"
                      sizes="500px"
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
                )}
                {/* Content below */}
                <div className={`p-3 ${isDark ? 'bg-transparent' : 'bg-white'}`}>
                  {linkMetadata.title && (
                    <div className={`font-semibold text-sm mb-1 line-clamp-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                      {linkMetadata.title}
                    </div>
                  )}
                  {linkMetadata.description && (
                    <div className={`text-xs mb-1 line-clamp-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                      {linkMetadata.description}
                    </div>
                  )}
                  <div className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                    {linkMetadata.siteName || getDomain(lastUrl)}
                  </div>
                </div>
              </div>
            ) : (
              // Fallback when metadata fetch fails
              <div className={`p-3 ${isDark ? 'bg-transparent' : 'bg-white'}`}>
                <div className={`font-semibold text-sm mb-0.5 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                  {getSiteName(getDomain(lastUrl))}
                </div>
                <div className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>{getDomain(lastUrl)}</div>
              </div>
            )}
          </div>
        )}

        {/* Videos */}
        {hasVideos && (
          <div className="mb-3 rounded-lg overflow-hidden">
            {uniqueVideoUrls.map((url, index) => {
              const videoUrl = videoSignedUrls.get(url) || url
              const isLoading = videoLoadingStates.get(url) ?? false
              return (
                <div key={`video-${url}-${index}`} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video rounded-lg overflow-hidden">
                  {isLoading ? (
                    <div className="w-full h-full flex items-center justify-center">
                      <div className="text-sm text-gray-500">Loading video...</div>
                    </div>
                  ) : (
                    <video
                      src={videoUrl}
                      controls
                      className="w-full h-full object-cover"
                      preload="metadata"
                      playsInline
                      autoPlay
                      muted
                      loop
                    />
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* Images */}
        {hasImages && (
          <div className="mb-3 rounded-lg overflow-hidden">
            {uniqueImageUrls.map((url, index) => {
              const imageUrl = getImageUrl(url) || url
              return (
              <div key={`image-${url}-${index}`} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video rounded-lg overflow-hidden">
                <Image
                  src={imageUrl}
                  alt=""
                  fill
                  className="object-cover"
                  unoptimized
                  sizes="(max-width: 600px) 500px, 500px"
                />
              </div>
              )
            })}
          </div>
        )}

        {/* Footer Actions - Reddit style pill buttons */}
        <div className="flex items-center gap-2 pt-2">
          {/* Vote button */}
          <button className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
            <ArrowUp className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
            <span className={`text-sm font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>Vote</span>
            <ArrowDown className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
          </button>
          
          {/* Comments */}
          <button className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
            <MessageCircle className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
            <span className={`text-sm font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>6</span>
          </button>
          
          {/* Bell/Notification */}
          <button className={`flex items-center justify-center w-9 h-9 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
            <Bell className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
          </button>
          
          {/* Share */}
          <button className={`flex items-center justify-center w-9 h-9 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
            <Share2 className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
          </button>
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-black border-t border-gray-800' : 'bg-white border-t border-gray-200'} px-4 py-3`}>
          <div className="flex items-center gap-2 mb-3">
            <Avatar className="w-6 h-6 flex-shrink-0">
              <AvatarFallback className={`${getAvatarColor(mockPost.username)} text-white text-[10px] font-bold`}>
                {mockPost.username.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className={`text-sm font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>r/{mockPost.username}</span>
            <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{mockPost.time}</span>
            <div className="ml-auto">
              <button className={`p-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </div>
          </div>
          
          <h3 className={`text-lg font-bold mb-2 leading-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>
            {mockPost.text}
          </h3>
          
          {/* Media */}
          {mockPost.imageUrl && (
            <div className="mb-3 rounded-lg overflow-hidden">
              <div className="relative bg-gray-100 aspect-video">
                <Image
                  src={mockPost.imageUrl}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 600px) 500px, 500px"
                />
              </div>
            </div>
          )}
          {mockPost.videoUrl && (
            <div className="mb-3 rounded-lg overflow-hidden">
              <div className="relative bg-gray-100 aspect-video">
                <video
                  src={mockPost.videoUrl}
                  className="w-full h-full object-cover"
                  loop
                  muted
                  playsInline
                  autoPlay
                />
              </div>
            </div>
          )}
          
          <div className="flex items-center gap-2">
            <button className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
              <ArrowUp className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
              <span className={`text-sm font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{Math.floor(Math.random() * 1000 + 500)}</span>
              <ArrowDown className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
            </button>
            <button className={`flex items-center gap-2 px-3 py-1.5 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
              <MessageCircle className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
              <span className={`text-sm font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{Math.floor(Math.random() * 100 + 10)}</span>
            </button>
            <button className={`flex items-center justify-center w-9 h-9 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
              <Bell className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
            </button>
            <button className={`flex items-center justify-center w-9 h-9 rounded-full border transition-colors ${isDark ? 'bg-transparent border-gray-700 hover:bg-gray-900' : 'bg-white border-gray-300 hover:bg-gray-50'}`}>
              <Share2 className={`w-5 h-5 ${isDark ? 'text-white' : 'text-gray-900'}`} />
            </button>
          </div>
        </div>
      ))}
      </div>

      {/* Reddit Mobile Footer - Fixed */}
      <div className={`border-t sticky z-30 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
        <div className="flex items-center justify-around px-2">
          {/* Home - Active */}
          <button className={`flex flex-col items-center gap-1 py-2 px-3 flex-1 ${isDark ? 'text-white' : 'text-gray-900'}`}>
            <Home className="h-6 w-6 fill-current" />
            <span className="text-[10px] font-medium">Home</span>
          </button>
          
          {/* Answers */}
          <button className={`flex flex-col items-center gap-1 py-2 px-3 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2L2 19h20L12 2z" strokeLinejoin="round"/>
            </svg>
            <span className="text-[10px]">Answers</span>
          </button>
          
          {/* Create */}
          <button className={`flex flex-col items-center gap-1 py-2 px-3 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <Plus className="h-6 w-6 stroke-[2.5]" />
            <span className="text-[10px]">Create</span>
          </button>
          
          {/* Chat */}
          <button className={`flex flex-col items-center gap-1 py-2 px-3 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <MessageCircle className="h-6 w-6" />
            <span className="text-[10px]">Chat</span>
          </button>
          
          {/* Inbox with notification badge */}
          <button className={`flex flex-col items-center gap-1 py-2 px-3 flex-1 relative ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <div className="relative">
              <Bell className="h-6 w-6" />
              <div className="absolute -top-1 -right-1 bg-[#FF4500] text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                2
              </div>
            </div>
            <span className="text-[10px]">Inbox</span>
          </button>
        </div>
      </div>
    </div>
  )
}

