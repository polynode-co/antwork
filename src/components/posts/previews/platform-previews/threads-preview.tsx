'use client'

import React, { useRef, useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Heart, MessageCircle, Repeat2, Send, MoreHorizontal, VolumeX, Play, Loader2, Menu, Search, Home, Plus, User } from 'lucide-react'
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

  // Handle autoplay when video loads
  useEffect(() => {
    if (isVideo && videoRef.current && videoUrl && !isLoading) {
      videoRef.current.play().then(() => {
        setIsPlaying(true)
      }).catch((error) => {
        console.error('Autoplay failed:', error)
      })
    }
  }, [isVideo, videoUrl, isLoading])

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
    ? "relative w-full max-w-[500px] rounded-lg overflow-hidden bg-black"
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
              autoPlay
              playsInline
              muted
              loop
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

  const imageUrl = getImageUrl(url) || url
  
  return (
    <div className={`${containerClass} ${isSingleItem ? 'aspect-video' : ''}`}>
      <Image
        src={imageUrl}
        alt=""
        fill
        className="object-cover"
        sizes={isSingleItem ? "(max-width: 600px) 100vw, 500px" : "200px"}
        unoptimized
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

// Format number for display (e.g., 1200 -> "1.2K")
function formatCount(count: number): string {
  if (count >= 1000000) {
    return (count / 1000000).toFixed(1) + 'M'
  }
  if (count >= 1000) {
    return (count / 1000).toFixed(1) + 'K'
  }
  return count.toString()
}

export const ThreadsPreview = React.memo(function ThreadsPreview({ post, account, mediaTypes, theme = 'light' }: ThreadsPreviewProps) {
  const mockContent = getMockContent('threads')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = React.useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  const hasMedia = mediaUrls.length > 0
  const userName = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { isVideo, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  
  // Use original mediaUrls array to preserve insertion order (left to right)
  // Deduplicate URLs to prevent duplicate rendering
  const allMedia = React.useMemo(() => {
    const seen = new Set<string>()
    return mediaUrls.filter(url => {
      if (seen.has(url)) {
        return false
      }
      seen.add(url)
      return true
    })
  }, [mediaUrls])
  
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
    <div className={`${isDark ? 'bg-black' : 'bg-white'} flex flex-col h-full`}>
      {/* Navigation Bar */}
      <div className={`flex-shrink-0 px-4 py-3 flex items-center justify-between ${isDark ? 'bg-black border-b border-gray-800' : 'bg-white border-b border-gray-200'}`}>
        <button className={`${isDark ? 'text-white' : 'text-gray-900'}`}>
          <Menu className="w-6 h-6" />
        </button>
        
        {/* Threads Logo */}
        <div className="flex items-center justify-center">
          <Image
            src="/threads-logo.webp"
            alt="Threads"
            width={32}
            height={32}
            className={isDark ? 'invert' : ''}
          />
        </div>
        
        <button className={`${isDark ? 'text-white' : 'text-gray-900'}`}>
          <Search className="w-6 h-6" />
        </button>
      </div>

      {/* Feed Content - Scrollable */}
      <div className="flex-1 overflow-y-auto">
        {/* User's Post */}
        <div className={`px-4 py-3 border-b flex-shrink-0 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`}>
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
                  <span className={`font-bold text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>{userName}</span>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>1m</span>
                </div>
                <button className={isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-500 hover:text-gray-700'}>
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </div>

              {/* Post text content */}
              <div className="mb-3">
                <p className={`whitespace-pre-wrap break-words text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                  {renderTextWithLinks(displayContent, isDark)}
                </p>
              </div>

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
                        key={`media-${url}-${index}`}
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
              <div className={`flex items-center gap-4 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                <button className={`flex items-center gap-1 ${isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}`}>
                  <Heart className="w-5 h-5 stroke-2" />
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{formatCount(124)}</span>
                </button>
                <button className={`flex items-center gap-1 ${isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}`}>
                  <MessageCircle className="w-5 h-5 stroke-2" />
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{formatCount(8)}</span>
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

        {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => {
        // Generate varied mock counts for each post
        const mockLikes = [42, 128, 1200, 567, 89][index % 5] || 42
        const mockComments = [3, 12, 0, 8, 5][index % 5] || 3
        
        return (
          <div key={index} className={`px-4 py-3 border-b flex-shrink-0 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`}>
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
                <span className="text-white text-sm font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
              </div>
              
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-bold text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>{mockPost.username}</span>
                    <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{mockPost.time}</span>
                  </div>
                </div>

                <div className="mb-2">
                  <p className={`whitespace-pre-wrap break-words text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                    {mockPost.text}
                  </p>
                </div>

                {/* Media */}
                {mockPost.imageUrl && (
                  <div className="relative w-full rounded-lg overflow-hidden mb-2 aspect-video">
                    <Image
                      src={mockPost.imageUrl}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="(max-width: 600px) 300px, 300px"
                    />
                  </div>
                )}
                {mockPost.videoUrl && (
                  <div className="relative w-full rounded-lg overflow-hidden mb-2 aspect-video">
                    <video
                      src={mockPost.videoUrl}
                      className="w-full h-full object-cover"
                      autoPlay
                      loop
                      muted
                      playsInline
                    />
                  </div>
                )}

                <div className={`flex items-center gap-4 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                  <button className={`flex items-center gap-1 ${isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}`}>
                    <Heart className="w-5 h-5 stroke-2" />
                    <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      {formatCount(mockLikes)}
                    </span>
                  </button>
                  <button className={`flex items-center gap-1 ${isDark ? 'hover:text-white transition-colors' : 'hover:text-gray-700 transition-colors'}`}>
                    <MessageCircle className="w-5 h-5 stroke-2" />
                    <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                      {mockComments > 0 ? formatCount(mockComments) : ''}
                    </span>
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
      })}
      </div>

      {/* Bottom Navigation Bar - Fixed */}
      <div className={`border-t sticky z-30 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'} px-6 pt-2 pb-6`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
        <div className="flex items-center justify-between max-w-md mx-auto">
          <button className={`${isDark ? 'text-white' : 'text-gray-900'}`}>
            <Home className="w-6 h-6 fill-current" />
          </button>
          <button className={`${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
            <Search className="w-6 h-6" />
          </button>
          <button className={`${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
            <Plus className="w-7 h-7" strokeWidth={2.5} />
          </button>
          <button className={`${isDark ? 'text-gray-500' : 'text-gray-400'} relative`}>
            <Heart className="w-6 h-6" />
            {/* Optional notification dot */}
            {/* <span className="absolute top-0 right-0 w-2 h-2 bg-pink-500 rounded-full"></span> */}
          </button>
          <button className={`${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
            <User className="w-6 h-6" />
          </button>
        </div>
        
        {/* Home Indicator */}
        <div className="flex justify-center mt-2">
          <div className="w-32 h-1 bg-white rounded-full"></div>
        </div>
      </div>
    </div>
  )
})
