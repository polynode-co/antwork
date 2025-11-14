'use client'

import React, { useRef, useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Heart, MessageCircle, Repeat2, Send, MoreHorizontal, VolumeX, Play, Loader2 } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'

interface LinkMetadata {
  title?: string
  description?: string
  image?: string
  url: string
  siteName?: string
}

interface ThreadsPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

interface VideoThumbnailProps {
  url: string
  videoUrl: string | null
  isVideo: boolean
  isLoading: boolean
  isSingleItem: boolean
}

function VideoThumbnail({ url, videoUrl, isVideo, isLoading, isSingleItem }: VideoThumbnailProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)

  const handleVideoClick = () => {
    if (!videoRef.current) return
    
    if (isPlaying) {
      videoRef.current.pause()
      setIsPlaying(false)
    } else {
      videoRef.current.play()
      setIsPlaying(true)
    }
  }

  const handleVideoPlay = () => {
    setIsPlaying(true)
  }

  const handleVideoPause = () => {
    setIsPlaying(false)
  }

  const handleVideoEnded = () => {
    setIsPlaying(false)
    if (videoRef.current) {
      videoRef.current.currentTime = 0
    }
  }

  const containerClass = isSingleItem
    ? "relative w-full max-w-[500px] rounded-lg overflow-hidden bg-gray-800"
    : "relative flex-shrink-0 w-[200px] h-[200px] rounded-lg overflow-hidden bg-gray-800"

  if (isVideo) {
    return (
      <div 
        className={`${containerClass} cursor-pointer group ${isSingleItem ? 'aspect-video' : ''}`}
        onClick={handleVideoClick}
      >
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center">
            <div className="text-sm text-gray-400">Loading...</div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              src={videoUrl || ''}
              className="w-full h-full object-cover"
              preload="metadata"
              playsInline
              muted
              onPlay={handleVideoPlay}
              onPause={handleVideoPause}
              onEnded={handleVideoEnded}
              onError={(e) => {
                console.error('Video load error:', e, videoUrl)
              }}
            />
            {/* Play button overlay when paused */}
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                <div className="bg-black/50 rounded-full p-3">
                  <Play className="w-6 h-6 text-white fill-white" />
                </div>
              </div>
            )}
            {/* Muted video indicator */}
            <div className="absolute bottom-2 right-2 bg-gray-900/70 rounded-full p-1.5">
              <VolumeX className="w-4 h-4 text-white" />
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className={`${containerClass} ${isSingleItem ? 'aspect-video' : ''}`}>
      <Image
        src={url}
        alt=""
        fill
        className="object-cover"
        sizes={isSingleItem ? "(max-width: 600px) 100vw, 500px" : "200px"}
      />
    </div>
  )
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

// Render text with links styled in blue
function renderTextWithLinks(text: string, isDark: boolean): React.ReactNode {
  if (!text) return text
  
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let key = 0
  
  // Combine both patterns - prioritize bold, then URLs
  const combinedRegex = /\*\*([^*]+)\*\*|\*([^*]+)\*|(https?:\/\/[^\s]+)/g
  let match

  while ((match = combinedRegex.exec(text)) !== null) {
    // Add text before the match
    if (match.index > lastIndex) {
      const beforeText = text.substring(lastIndex, match.index)
      if (beforeText) {
        parts.push(
          React.createElement(React.Fragment, { key: `text-${key++}` }, beforeText)
        )
      }
    }
    
    // match[1] is for **text**, match[2] is for *text*, match[3] is for URL
    if (match[1] || match[2]) {
      // Bold text
      const boldContent = match[1] || match[2]
      parts.push(
        React.createElement('strong', { key: `bold-${key++}` }, boldContent)
      )
    } else if (match[3]) {
      // URL - style in blue
      const url = match[3]
      parts.push(
        React.createElement('span', 
          { 
            key: `link-${key++}`, 
            className: isDark ? 'text-blue-400' : 'text-blue-500'
          }, 
          url
        )
      )
    }
    
    lastIndex = match.index + match[0].length
  }

  // Add remaining text after the last match
  if (lastIndex < text.length) {
    const remainingText = text.substring(lastIndex)
    if (remainingText) {
      parts.push(
        React.createElement(React.Fragment, { key: `text-${key++}` }, remainingText)
      )
    }
  }

  // If no matches found, return original text
  return parts.length > 0 ? React.createElement(React.Fragment, null, ...parts) : text
}

export function ThreadsPreview({ post, account, mediaTypes, theme = 'light' }: ThreadsPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { isVideo, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  
  // Use original mediaUrls array to preserve insertion order (left to right)
  const allMedia = mediaUrls
  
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

    fetch(`/api/link/metadata?url=${encodeURIComponent(lastUrl)}`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error('Failed to fetch metadata')
        }
        const data = await res.json()
        console.log('Link metadata received:', data)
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

  return (
    <div className={`${isDark ? 'bg-[#1a1a1a] border-gray-700' : 'bg-white border-gray-300'} border rounded-lg p-4`}>
      <div className="flex items-start gap-3">
        {/* Avatar */}
        <Avatar className="w-10 h-10 flex-shrink-0">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-gray-600 text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        
        {/* Content area - username, text, media aligned vertically */}
        <div className="flex-1 min-w-0">
          {/* Username row */}
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <span className={`font-bold text-base ${isDark ? 'text-white' : 'text-gray-900'}`}>{userName}</span>
              <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>1m</span>
            </div>
            <button className={isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}>
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>

          {/* Post text content */}
          {displayContent && (
            <div className="mb-3">
              <p className={`whitespace-pre-wrap break-words text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {renderTextWithLinks(displayContent, isDark)}
              </p>
            </div>
          )}

          {/* Link Preview Card - Only show the last URL (not when media is attached) */}
          {hasLinks && lastUrl && !hasMedia && (
            <div className={`mb-3 rounded-lg overflow-hidden border ${isDark ? 'border-gray-700' : 'border-gray-200'} w-full max-w-[410px]`}>
              {isLoadingMetadata ? (
                <div className="flex flex-col">
                  {/* Top section - loading state (white background) */}
                  <div className="w-full h-[200px] bg-white flex items-center justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                  </div>
                  {/* Bottom section - loading state (black background) */}
                  <div className="p-3 bg-black">
                    <div className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded bg-gray-700 flex items-center justify-center">
                        <span className="text-[8px] text-white font-bold">
                          {getSiteName(getDomain(lastUrl)).charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <span className="text-xs text-gray-400">
                        {getDomain(lastUrl)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col">
                  {/* Top section - image or logo (white background) - Fixed height */}
                  <div className="relative w-full h-[200px] bg-white flex items-center justify-center">
                    {linkMetadata?.image && !imageError ? (
                      <Image
                        src={`/api/image/proxy-external?url=${encodeURIComponent(linkMetadata.image)}`}
                        alt={linkMetadata.title || ''}
                        fill
                        className="object-contain p-4"
                        sizes="(max-width: 410px) 100vw, 410px"
                        unoptimized
                        onError={() => {
                          console.error('Image load error:', linkMetadata.image)
                          setImageError(true)
                        }}
                        onLoad={(e) => {
                          const img = e.target as HTMLImageElement
                          // Check if image is the 1x1 transparent error pixel
                          if (img.naturalWidth === 1 && img.naturalHeight === 1) {
                            console.log('Detected error placeholder, showing fallback')
                            setImageError(true)
                          } else {
                            console.log('Image loaded successfully:', linkMetadata.image, img.naturalWidth, 'x', img.naturalHeight)
                          }
                        }}
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-full flex items-center justify-center bg-gray-100">
                        <span className="text-2xl font-bold text-gray-800">
                          {(linkMetadata?.siteName || getSiteName(getDomain(lastUrl))).charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  {/* Bottom section - content (black background) */}
                  <div className="p-3 bg-black">
                    <div className="flex items-center gap-2 mb-1">
                      <div className="w-4 h-4 flex-shrink-0">
                        {/* Small favicon - using first letter as fallback */}
                        <div className="w-4 h-4 rounded bg-gray-700 flex items-center justify-center">
                          <span className="text-[8px] text-white font-bold">
                            {(linkMetadata?.siteName || getSiteName(getDomain(lastUrl))).charAt(0).toUpperCase()}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs text-gray-400">
                        {getDomain(lastUrl)}
                      </span>
                    </div>
                    {linkMetadata?.title ? (
                      <div className="font-semibold text-sm text-white">
                        {linkMetadata.title}
                      </div>
                    ) : (
                      <div className="font-semibold text-sm text-white">
                        {getSiteName(getDomain(lastUrl))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          
          {/* Media carousel */}
          {hasMedia && allMedia.length > 0 && (
            <div className={`mb-3 ${allMedia.length > 1 ? 'flex gap-2 overflow-x-auto scrollbar-hide' : ''}`}>
              {allMedia.map((url, index) => {
                const isVideoMedia = isVideo(url)
                const videoUrl = isVideoMedia ? (videoSignedUrls.get(url) || url) : null
                const isLoading = isVideoMedia ? (videoLoadingStates.get(url) ?? false) : false
                const isSingleItem = allMedia.length === 1
                
                return (
                  <VideoThumbnail
                    key={`media-${index}`}
                    url={url}
                    videoUrl={videoUrl}
                    isVideo={isVideoMedia}
                    isLoading={isLoading}
                    isSingleItem={isSingleItem}
                  />
                )
              })}
            </div>
          )}

          {/* Interaction icons */}
          <div className={`flex items-center gap-6 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Heart className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <MessageCircle className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Repeat2 className="w-5 h-5 stroke-2" />
            </button>
            <button className={isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}>
              <Send className="w-5 h-5 stroke-2" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

