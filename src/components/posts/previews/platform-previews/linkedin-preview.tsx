'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { ThumbsUp, MessageCircle, Repeat2, Send, Globe, MoreHorizontal, ChevronDown, File, Loader2, Search, SlidersHorizontal, MessageSquare, Home, Users, Plus, Bell, Briefcase, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useVideoHandling } from './use-video-handling'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { getImageUrl } from '@/lib/image-utils'

interface LinkMetadata {
  title?: string
  description?: string
  image?: string
  url: string
  siteName?: string
}

interface LinkedInPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'> // Optional mapping of URL to media type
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

// Render text with hashtags and URLs styled
function renderLinkedInText(text: string) {
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  
  // Combined regex to match hashtags and URLs
  const regex = /(#\w+)|(https?:\/\/[^\s]+)/g
  let match
  
  while ((match = regex.exec(text)) !== null) {
    // Add text before the match
    if (match.index > lastIndex) {
      parts.push(text.substring(lastIndex, match.index))
    }
    
    // Add the matched hashtag or URL
    if (match[1]) {
      // Hashtag
      parts.push(
        <span key={match.index} className="text-[#0A66C2] hover:underline cursor-pointer">
          {match[1]}
        </span>
      )
    } else if (match[2]) {
      // URL - keep it as is (will be in link preview)
      parts.push(match[2])
    }
    
    lastIndex = regex.lastIndex
  }
  
  // Add remaining text
  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex))
  }
  
  return <>{parts}</>
}

interface LinkedInPreviewPropsExtended extends LinkedInPreviewProps {
  theme?: 'light' | 'dark'
}

// Separate component for video player to handle state properly
function VideoPlayer({ videoUrl, isLoading, index }: { videoUrl: string; isLoading: boolean; index: number }) {
  const [hasError, setHasError] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [duration, setDuration] = useState<string>('')
  
  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }
  
  return (
    <div className="relative bg-gray-100 aspect-video w-full min-h-0">
      {isLoading ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="text-sm text-gray-500">Loading video...</div>
        </div>
      ) : hasError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-200">
          <div className="text-sm text-gray-500 mb-2">Video failed to load</div>
          <button
            onClick={() => {
              setHasError(false)
              setRetryKey(prev => prev + 1)
            }}
            className="text-xs text-blue-600 hover:text-blue-700 underline"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <video
            key={`video-element-${index}-${videoUrl}-${retryKey}`}
            src={videoUrl}
            controls
            className="w-full h-full object-cover"
            preload="metadata"
            playsInline
            autoPlay
            muted
            loop
            style={{ display: 'block' }}
            onError={(e) => {
              console.error('Video load error:', e, videoUrl)
              const target = e.target as HTMLVideoElement
              console.error('Video error details:', {
                error: target.error,
                networkState: target.networkState,
                readyState: target.readyState,
                src: videoUrl,
                code: target.error?.code,
                message: target.error?.message
              })
              setHasError(true)
            }}
            onLoadStart={() => {
              console.log('Video loading started:', videoUrl)
              setHasError(false)
            }}
            onCanPlay={() => {
              console.log('Video can play:', videoUrl)
              setHasError(false)
            }}
            onLoadedData={() => {
              console.log('Video data loaded:', videoUrl)
            }}
            onLoadedMetadata={(e) => {
              const video = e.target as HTMLVideoElement
              if (video.duration && !isNaN(video.duration)) {
                setDuration(formatDuration(video.duration))
              }
            }}
          />
          {duration && (
            <div className="absolute top-3 right-3 bg-black/80 text-white text-sm font-medium px-2 py-0.5 rounded">
              {duration}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export const LinkedInPreview = React.memo(function LinkedInPreview({ post, account, mediaTypes, theme = 'light' }: LinkedInPreviewPropsExtended) {
  const { userProfile } = useAuth()
  const mockContent = getMockContent('linkedin')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userAvatar = account.profileImageUrl
  
  // Use shared video handling hook
  const { pdfUrls, videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  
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
  
  const hasPdfs = pdfUrls.length > 0
  const hasVideos = uniqueVideoUrls.length > 0
  // Don't show images section if we have videos to prevent any duplicates
  const hasImages = uniqueImageUrls.length > 0 && uniqueVideoUrls.length === 0
  
  // Debug logging
  useEffect(() => {
    if (hasMedia) {
      console.log('LinkedIn Preview - Media Detection:', {
        totalMediaUrls: mediaUrls.length,
        videoUrls: videoUrls.length,
        imageUrls: imageUrls.length,
        pdfUrls: pdfUrls.length,
        mediaTypes: mediaTypes ? Array.from(mediaTypes.entries()) : 'none',
        videoUrlsList: videoUrls,
        videoSignedUrls: Array.from(videoSignedUrls.entries())
      })
    }
  }, [hasMedia, mediaUrls.length, videoUrls.length, imageUrls.length, pdfUrls.length, mediaTypes, videoUrls, videoSignedUrls])
  
  // Construct LinkedIn headline from user profile
  const getProfileHeadline = (): string => {
    if (!userProfile) return 'Professional'
    
    const role = userProfile.role
    const company = userProfile.company
    
    if (role && company) {
      return `${role} at ${company}`
    } else if (role) {
      return role
    } else if (company) {
      return company
    }
    
    return 'Professional'
  }
  
  const profileTitle = getProfileHeadline()
  
  // Extract URLs from content - only use the last URL for link preview
  const allUrls = extractUrls(displayContent)
  const lastUrl = allUrls.length > 0 ? allUrls[allUrls.length - 1] : null
  const hasLinks = !!lastUrl
  
  // Keep all URLs in the text content - don't remove any
  const contentWithoutUrls = displayContent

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
  
  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} flex flex-col h-full`}>
      {/* LinkedIn Mobile Header */}
      <div className={`flex-shrink-0 px-4 py-3 border-b ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`}>
        <div className="flex items-center gap-3">
          <Avatar className="w-8 h-8 flex-shrink-0">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-gray-600 text-white text-xs">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-md ${isDark ? 'bg-gray-900' : 'bg-gray-100'}`}>
            <Search className={`h-4 w-4 ${isDark ? 'text-gray-400' : 'text-gray-600'}`} />
            <span className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>Search</span>
          </div>
          <button className={`p-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <SlidersHorizontal className="h-5 w-5" />
          </button>
          <button className={`p-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <MessageSquare className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Feed Content - Scrollable */}
      <div className="flex-1 overflow-y-auto">
        {/* Post */}
        <div className={`border-b flex-shrink-0 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`}>
        {/* Header */}
        <div className={`px-4 pt-3 pb-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
          <div className="flex gap-2">
            <Avatar className="w-12 h-12 flex-shrink-0">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-gray-600 text-white">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1 mb-0.5">
                <span className={`font-semibold text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>{userName}</span>
                {/* LinkedIn Icon */}
                <div className="w-3.5 h-3.5 bg-[#0A66C2] flex items-center justify-center rounded-sm flex-shrink-0">
                  <span className="text-white font-bold text-[8px] leading-none">in</span>
                </div>
                <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>• 2nd</span>
              </div>
              <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'} line-clamp-1`}>
                {profileTitle.length > 40 ? `${profileTitle.substring(0, 40)}...` : profileTitle}
              </div>
              {userProfile?.website && (
                <a href={userProfile.website} className="text-xs text-[#0A66C2] hover:underline line-clamp-1">
                  Visit my profile
                </a>
              )}
              <div className={`flex items-center gap-1 text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                <span>1h</span>
                <span>•</span>
                <Globe className="h-3 w-3" />
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button className={`${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-600 hover:text-gray-700'}`}>
                <MoreHorizontal className="h-5 w-5" />
              </button>
              <button className={`${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-600 hover:text-gray-700'}`}>
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
        
        {/* Post Content */}
        <div className={`px-4 pb-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
          <p className={`text-sm leading-5 whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-gray-900'}`}>
            {renderLinkedInText(contentWithoutUrls)}
          </p>
          {contentWithoutUrls.length > 150 && (
            <button className={`text-xs mt-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              ...more
            </button>
          )}
        </div>

        {/* Link Preview - Only show the last URL (not when media is attached) */}
        {hasLinks && lastUrl && !hasMedia && (
            <div className={`mx-4 mb-3 border rounded-lg overflow-hidden transition-colors cursor-pointer ${isDark ? 'border-gray-700 hover:bg-gray-900' : 'border-gray-200 hover:bg-gray-50'}`}>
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
                        // Check if image is the 1x1 transparent error pixel
                        if (img.naturalWidth === 1 && img.naturalHeight === 1) {
                          console.log('Detected error placeholder, showing fallback')
                          setImageError(true)
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="w-20 bg-[#E7F3FF] flex items-center justify-center flex-shrink-0">
                    <div className="w-10 h-10 bg-[#0A66C2] rounded-full flex items-center justify-center">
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
                <div className="w-20 bg-[#E7F3FF] flex items-center justify-center flex-shrink-0">
                  <div className="w-10 h-10 bg-[#0A66C2] rounded-full flex items-center justify-center">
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

        {/* Media */}
        {hasMedia && (
          <div className={`flex-shrink-0 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
          {/* Videos */}
          {hasVideos && uniqueVideoUrls.map((url, index) => {
            // Use signed URL if available, otherwise use original URL
            const videoUrl = videoSignedUrls.get(url) || url
            const isLoading = videoLoadingStates.get(url) ?? false
            
            return (
              <VideoPlayer
                key={`video-${url}-${index}`}
                videoUrl={videoUrl}
                isLoading={isLoading}
                index={index}
              />
            )
          })}
          {/* Images - Grouped layout with consistent height */}
          {hasImages && (() => {
            const totalImages = uniqueImageUrls.length
            
            // Base container with fixed height matching single image (16:9 aspect ratio)
            const containerStyle = { aspectRatio: '16/9' }
            
            // Single image: full width
            if (totalImages === 1) {
              return (
                <div className="relative bg-gray-100 w-full" style={containerStyle}>
                  <Image
                    src={getImageUrl(uniqueImageUrls[0]) || uniqueImageUrls[0]}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="(max-width: 600px) 500px, 500px"
                    unoptimized
                  />
                </div>
              )
            }
            
            // Two images: side by side (each takes half width, full height)
            if (totalImages === 2) {
              return (
                <div className="grid grid-cols-2 gap-0.5 w-full" style={containerStyle}>
                  {uniqueImageUrls.map((url, index) => {
                    const imageUrl = getImageUrl(url) || url
                    return (
                    <div key={`img-${url}-${index}`} className="relative bg-gray-100 w-full h-full">
                      <Image
                        src={imageUrl}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="(max-width: 600px) 250px, 300px"
                        unoptimized
                      />
                    </div>
                    )
                  })}
                </div>
              )
            }
            
            // Three images: large on left (full height), 2 stacked on right (each half height)
            if (totalImages === 3) {
              return (
                <div className="grid grid-cols-2 gap-0.5 w-full" style={{ ...containerStyle, gridTemplateRows: '1fr 1fr' }}>
                  <div className="relative bg-gray-100 row-span-2 w-full h-full">
                    <Image
                      src={getImageUrl(uniqueImageUrls[0]) || uniqueImageUrls[0]}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="(max-width: 600px) 300px, 300px"
                      unoptimized
                    />
                  </div>
                  {uniqueImageUrls.slice(1, 3).map((url, index) => {
                    const imageUrl = getImageUrl(url) || url
                    return (
                    <div key={`img-${url}-${index + 1}`} className="relative bg-gray-100 w-full h-full">
                      <Image
                        src={imageUrl}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="(max-width: 600px) 250px, 300px"
                        unoptimized
                      />
                    </div>
                    )
                  })}
                </div>
              )
            }
            
            // Four images: large on left (full height), 3 stacked on right (each 1/3 height)
            if (totalImages === 4) {
              return (
                <div className="grid grid-cols-2 gap-0.5 w-full" style={{ ...containerStyle, gridTemplateRows: '1fr 1fr 1fr' }}>
                  <div className="relative bg-gray-100 row-span-3 w-full h-full">
                    <Image
                      src={getImageUrl(uniqueImageUrls[0]) || uniqueImageUrls[0]}
                      alt=""
                      fill
                      className="object-cover"
                      sizes="(max-width: 600px) 300px, 300px"
                      unoptimized
                    />
                  </div>
                  {uniqueImageUrls.slice(1, 4).map((url, index) => {
                    const imageUrl = getImageUrl(url) || url
                    return (
                    <div key={`img-${url}-${index + 1}`} className="relative bg-gray-100 w-full h-full">
                      <Image
                        src={imageUrl}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="(max-width: 600px) 250px, 300px"
                        unoptimized
                      />
                    </div>
                    )
                  })}
                </div>
              )
            }
            
            // Five or more images: large on left (full height), 3 stacked on right (each 1/3 height, last shows +N overlay)
            return (
              <div className="grid grid-cols-2 gap-0.5 w-full" style={{ ...containerStyle, gridTemplateRows: '1fr 1fr 1fr' }}>
                <div className="relative bg-gray-100 row-span-3 w-full h-full">
                  <Image
                    src={getImageUrl(uniqueImageUrls[0]) || uniqueImageUrls[0]}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="(max-width: 600px) 300px, 300px"
                    unoptimized
                  />
                </div>
                {uniqueImageUrls.slice(1, 4).map((url, index) => {
                  const isLast = index === 2 && totalImages > 4
                  const remainingCount = totalImages - 4
                  const imageUrl = getImageUrl(url) || url
                  
                  return (
                    <div key={`img-${url}-${index + 1}`} className="relative bg-gray-100 w-full h-full">
                      <Image
                        src={imageUrl}
                        alt=""
                        fill
                        className="object-cover"
                        sizes="(max-width: 600px) 250px, 300px"
                        unoptimized
                      />
                      {isLast && (
                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                          <span className="text-white text-2xl font-semibold">
                            +{remainingCount}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })()}
          {/* PDFs */}
          {hasPdfs && pdfUrls.map((url, index) => {
            // Extract filename from URL
            const fileName = url.split('/').pop()?.split('?')[0] || `Document ${index + 1}.pdf`
            return (
              <div key={`pdf-${index}`} className="border-t border-gray-200 first:border-t-0">
                <div className="p-4 bg-gray-50 hover:bg-gray-100 transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-[#0A66C2] rounded flex items-center justify-center flex-shrink-0">
                      <File className="w-6 h-6 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-gray-800 text-sm truncate">
                        {fileName}
                      </div>
                      <div className="text-xs text-gray-500">PDF Document</div>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
          </div>
        )}

        {/* Reactions Section */}
        <div className={`px-4 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
          <div className="flex items-center gap-1.5">
            <div className="flex items-center -space-x-0.5">
              <div className="w-4 h-4 rounded-full bg-[#0A66C2] flex items-center justify-center text-[10px]">
                👍
              </div>
              <div className="w-4 h-4 rounded-full bg-[#6DAA4A] flex items-center justify-center text-[10px]">
                🙌
              </div>
              <div className="w-4 h-4 rounded-full bg-[#E16745] flex items-center justify-center text-[10px]">
                👏
              </div>
            </div>
            <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>36</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>26 comments</span>
            <span className={`text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>•</span>
            <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>1 repost</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className={`flex items-center border-t px-3 py-1 flex-shrink-0 ${isDark ? 'border-gray-700 bg-black' : 'border-gray-200 bg-white'}`}>
          {/* Profile picture with dropdown */}
          <button className={`flex items-center justify-center gap-0.5 mr-2 flex-shrink-0 rounded-lg px-1 py-1 transition-colors ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-100'}`}>
            <Avatar className="w-7 h-7">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-[#0A66C2] text-white text-xs">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <ChevronDown className={`h-3 w-3 ${isDark ? 'text-gray-400' : 'text-gray-600'}`} />
          </button>
          
          {/* Action buttons */}
          <div className="flex items-center justify-around flex-1">
            <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
              <ThumbsUp className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
              <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Like</span>
            </button>
            <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
              <MessageCircle className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
              <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Comment</span>
            </button>
            <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
              <Repeat2 className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
              <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Repost</span>
            </button>
            <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
              <Send className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
              <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Send</span>
            </button>
          </div>
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      <div>
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`border-b flex-shrink-0 ${isDark ? 'bg-black border-gray-800' : 'bg-white border-gray-200'}`}>
          {/* Header */}
          <div className={`px-4 pt-3 pb-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
            <div className="flex gap-2">
              <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
                <span className="text-white font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1 mb-0.5">
                  <span className={`font-semibold text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}>
                    {mockPost.username.replace('_', ' ')}
                  </span>
                  {/* LinkedIn Icon */}
                  <div className="w-3.5 h-3.5 bg-[#0A66C2] flex items-center justify-center rounded-sm flex-shrink-0">
                    <span className="text-white font-bold text-[8px] leading-none">in</span>
                  </div>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>• 1st</span>
                </div>
                <div className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'} line-clamp-1`}>
                  {mockPost.title || 'Professional'}
                </div>
                <div className={`flex items-center gap-1 text-xs ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
                  <span>{mockPost.time}</span>
                  <span>•</span>
                  <Globe className="h-3 w-3" />
                </div>
              </div>
              <button className={`self-start ${isDark ? 'text-gray-400 hover:text-gray-300' : 'text-gray-600 hover:text-gray-700'}`}>
                <MoreHorizontal className="h-5 w-5" />
              </button>
            </div>
          </div>
          
          {/* Post Content */}
          <div className={`px-4 pb-2 ${isDark ? 'bg-black' : 'bg-white'}`}>
            <p className={`text-sm leading-5 whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-gray-900'}`}>
              {mockPost.text}
            </p>
          </div>

          {/* Media */}
          {mockPost.imageUrl && (
            <div className="relative bg-gray-100 aspect-video">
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
          )}

          {/* Reactions Section */}
          <div className={`px-4 py-2 flex items-center justify-between ${isDark ? 'bg-black' : 'bg-white'}`}>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center -space-x-0.5">
                <div className="w-4 h-4 rounded-full bg-[#0A66C2] flex items-center justify-center text-[10px]">
                  👍
                </div>
                <div className="w-4 h-4 rounded-full bg-[#6DAA4A] flex items-center justify-center text-[10px]">
                  🙌
                </div>
                <div className="w-4 h-4 rounded-full bg-[#E16745] flex items-center justify-center text-[10px]">
                  👏
                </div>
              </div>
              <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>{Math.floor(Math.random() * 100)}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>{Math.floor(Math.random() * 20)} comments</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className={`flex items-center border-t px-3 py-1 flex-shrink-0 ${isDark ? 'border-gray-700 bg-black' : 'border-gray-200 bg-white'}`}>
            {/* Profile picture with dropdown */}
            <button className={`flex items-center justify-center gap-0.5 mr-2 flex-shrink-0 rounded-lg px-1 py-1 transition-colors ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-100'}`}>
              <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center`}>
                <span className="text-white text-xs font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
              </div>
              <ChevronDown className={`h-3 w-3 ${isDark ? 'text-gray-400' : 'text-gray-600'}`} />
            </button>
            
            {/* Action buttons */}
            <div className="flex items-center justify-around flex-1">
              <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
                <ThumbsUp className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
                <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Like</span>
              </button>
              <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
                <MessageCircle className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
                <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Comment</span>
              </button>
              <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
                <Repeat2 className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
                <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Repost</span>
              </button>
              <button className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-300' : 'hover:bg-gray-100 text-gray-700'}`}>
                <Send className={`h-5 w-5 flex-shrink-0 ${isDark ? 'text-gray-300' : 'text-gray-700'}`} />
                <span className={`text-xs ${isDark ? 'text-gray-300' : 'text-gray-700'}`}>Send</span>
              </button>
            </div>
          </div>
        </div>
      ))}
      </div>
      </div>

      {/* LinkedIn Mobile Footer - Fixed */}
      <div className={`border-t sticky z-30 ${isDark ? 'bg-[#1d1d1d] border-gray-800' : 'bg-[#f3f2ef] border-gray-300'}`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
        <div className="flex items-center justify-around">
          {/* Home - Active */}
          <button className="flex flex-col items-center gap-1 py-2 px-2 flex-1 relative">
            <Home className="h-6 w-6 fill-current" style={{ color: isDark ? '#fff' : '#000' }} />
            <span className="text-[10px]" style={{ color: isDark ? '#fff' : '#000' }}>Home</span>
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#057642]" />
          </button>
          
          {/* My Network */}
          <button className={`flex flex-col items-center gap-1 py-2 px-2 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <Users className="h-6 w-6" />
            <span className="text-[10px]">My Network</span>
          </button>
          
          {/* Post */}
          <button className={`flex flex-col items-center gap-1 py-2 px-2 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <Plus className="h-6 w-6" />
            <span className="text-[10px]">Post</span>
          </button>
          
          {/* Notifications */}
          <button className={`flex flex-col items-center gap-1 py-2 px-2 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <Bell className="h-6 w-6" />
            <span className="text-[10px]">Notifications</span>
          </button>
          
          {/* Jobs */}
          <button className={`flex flex-col items-center gap-1 py-2 px-2 flex-1 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
            <Briefcase className="h-6 w-6" />
            <span className="text-[10px]">Jobs</span>
          </button>
        </div>
      </div>
    </div>
  )
})
