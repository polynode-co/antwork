'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share, Loader2, Home, Search, Bell, Mail, Plus, MoreHorizontal, BadgeCheck } from 'lucide-react'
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

interface XPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export const XPreview = React.memo(function XPreview({ post, account, mediaTypes, theme = 'light' }: XPreviewProps) {
  const mockContent = getMockContent('x')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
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
  // Theme-aware colors
  const bgColor = isDark ? 'bg-black' : 'bg-white'
  const textColor = isDark ? 'text-white' : 'text-gray-900'
  const secondaryTextColor = isDark ? 'text-gray-500' : 'text-gray-600'
  const borderColor = isDark ? 'border-gray-800' : 'border-gray-200'
  const hoverBgColor = isDark ? 'hover:bg-gray-900' : 'hover:bg-gray-50'
  const linkPreviewBg = isDark ? 'bg-gray-900' : 'bg-gray-50'
  const linkPreviewBorder = isDark ? 'border-gray-700' : 'border-gray-300'
  const mediaBg = isDark ? 'bg-gray-900' : 'bg-gray-100'

  return (
    <div className={`flex flex-col h-full ${bgColor}`}>
        {/* Top Navigation Bar */}
        <div className={`flex-none ${bgColor} pt-2 pb-1 px-4`}>
          <div className="flex items-center justify-between mb-3">
            {/* User Avatar */}
            <Avatar className="w-8 h-8">
              <AvatarImage src={userAvatar} />
              <AvatarFallback className="bg-palette-navy text-white text-xs">
                {userName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            
            {/* X Logo */}
            <div className="flex-1 flex justify-center">
              <Image 
                src="/x-logo.svg" 
                alt="X" 
                width={24} 
                height={24} 
                style={isDark ? { filter: 'brightness(0) invert(1)' } : undefined}
              />
            </div>
            
            {/* Empty space for balance */}
            <div className="w-8" />
          </div>
          
          {/* Tabs */}
          <div className={`flex border-b ${borderColor}`}>
            <button className={`flex-1 pb-3 ${textColor} font-bold border-b-4 border-blue-500`}>
              For you
            </button>
            <button className={`flex-1 pb-3 ${secondaryTextColor} font-bold`}>
              Following
            </button>
          </div>
        </div>

        {/* Feed Content */}
        <div className="flex-1 overflow-y-auto">
          {/* User's Post */}
          <div className={`${bgColor} p-4 border-b ${borderColor}`}>
            <div className="flex gap-3">
              <Avatar className="w-10 h-10 flex-shrink-0">
                <AvatarImage src={userAvatar} />
                <AvatarFallback className="bg-palette-navy text-white">
                  {userName.charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    <span className={`font-bold ${textColor} truncate max-w-[80px]`}>{userName}</span>
                    <BadgeCheck className="w-4 h-4 text-yellow-500 flex-shrink-0" fill="currentColor" />
                    <span className={`${secondaryTextColor} truncate max-w-[100px]`}>@{userHandle}</span>
                    <span className={`${secondaryTextColor} flex-shrink-0`}>· 4h</span>
                  </div>
                  <button className={`${secondaryTextColor} ${isDark ? 'hover:text-white' : 'hover:text-gray-900'} flex-shrink-0`}>
                    <MoreHorizontal className="w-5 h-5" />
                  </button>
                </div>
                <p className={`whitespace-pre-wrap break-words ${textColor} mb-3`}>
                  {renderTextWithLinks(displayContent, isDark)}
                </p>

                {/* Link Preview - Only show the last URL (not when media is attached) */}
                {hasLinks && lastUrl && !hasMedia && (
                  <div className={`border ${linkPreviewBorder} rounded-2xl overflow-hidden mb-3 transition-colors cursor-pointer ${hoverBgColor}`}>
                    {isLoadingMetadata ? (
                      <div className="flex items-center justify-center p-8">
                        <Loader2 className={`h-5 w-5 animate-spin ${secondaryTextColor}`} />
                      </div>
                    ) : linkMetadata ? (
                      <div className="flex">
                        {/* Left side - image or icon */}
                        {linkMetadata.image && !imageError ? (
                          <div className={`w-32 h-32 flex-shrink-0 relative ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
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
                          <div className={`w-20 ${bgColor} flex items-center justify-center flex-shrink-0`}>
                            <div className={`w-10 h-10 ${isDark ? 'bg-gray-800' : 'bg-gray-200'} rounded-full flex items-center justify-center`}>
                              <span className={`${textColor} font-semibold text-sm`}>
                                {(linkMetadata.siteName || getSiteName(getDomain(lastUrl))).charAt(0).toUpperCase()}
                              </span>
                            </div>
                          </div>
                        )}
                        {/* Right side - content */}
                        <div className={`flex-1 p-3 min-w-0 ${linkPreviewBg}`}>
                          {linkMetadata.title && (
                            <div className={`font-semibold text-sm mb-1 line-clamp-2 ${textColor}`}>
                              {linkMetadata.title}
                            </div>
                          )}
                          {linkMetadata.description && (
                            <div className={`text-xs mb-1 line-clamp-2 ${isDark ? 'text-gray-300' : 'text-gray-600'}`}>
                              {linkMetadata.description}
                            </div>
                          )}
                          <div className={`text-xs ${secondaryTextColor}`}>
                            {linkMetadata.siteName || getDomain(lastUrl)}
                          </div>
                        </div>
                      </div>
                    ) : (
                      // Fallback when metadata fetch fails
                      <div className="flex">
                        <div className={`w-20 ${bgColor} flex items-center justify-center flex-shrink-0`}>
                          <div className={`w-10 h-10 ${isDark ? 'bg-gray-800' : 'bg-gray-200'} rounded-full flex items-center justify-center`}>
                            <span className={`${textColor} font-semibold text-sm`}>
                              {getSiteName(getDomain(lastUrl)).charAt(0).toUpperCase()}
                            </span>
                          </div>
                        </div>
                        <div className={`flex-1 p-3 ${linkPreviewBg}`}>
                          <div className={`font-semibold text-sm mb-0.5 ${textColor}`}>
                            {getSiteName(getDomain(lastUrl))}
                          </div>
                          <div className={`text-xs ${secondaryTextColor}`}>{getDomain(lastUrl)}</div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                
                {/* Videos */}
                {hasVideos && (
                  <div className={`rounded-2xl overflow-hidden border ${borderColor}`}>
                    {uniqueVideoUrls.map((url, index) => {
                      const videoUrl = videoSignedUrls.get(url) || url
                      const isLoading = videoLoadingStates.get(url) ?? false
                      return (
                        <div key={`video-${url}-${index}`} className={`relative ${mediaBg} aspect-video`}>
                          {isLoading ? (
                            <div className="w-full h-full flex items-center justify-center">
                              <div className={`text-sm ${secondaryTextColor}`}>Loading video...</div>
                            </div>
                          ) : (
                            <video
                              src={videoUrl}
                              controls
                              className="w-full h-full object-cover"
                              preload="metadata"
                              playsInline
                              autoPlay
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Images */}
                {hasImages && (
                  <div className={`rounded-2xl overflow-hidden border ${borderColor} ${
                    uniqueImageUrls.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
                  }`}>
                    {uniqueImageUrls.slice(0, 4).map((url, index) => {
                      const imageUrl = getImageUrl(url) || url
                      return (
                        <div key={`image-${url}-${index}`} className={`relative ${mediaBg} aspect-video`}>
                          <Image
                            src={imageUrl}
                            alt=""
                            fill
                            className="object-cover"
                            sizes="(max-width: 600px) 300px, 300px"
                            unoptimized
                          />
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Interaction Buttons */}
                <div className={`flex items-center justify-between mt-3 ${secondaryTextColor}`}>
                  <button className="flex items-center gap-2 transition-colors hover:text-blue-400">
                    <MessageCircle className="w-5 h-5" />
                    <span className="text-sm">26</span>
                  </button>
                  <button className="flex items-center gap-2 transition-colors hover:text-green-400">
                    <Repeat2 className="w-5 h-5" />
                    <span className="text-sm">96</span>
                  </button>
                  <button className="flex items-center gap-2 transition-colors hover:text-pink-500">
                    <Heart className="w-5 h-5" />
                    <span className="text-sm">642</span>
                  </button>
                  <button className="flex items-center gap-2 transition-colors hover:text-blue-400">
                    <BarChart3 className="w-5 h-5" />
                    <span className="text-sm">12M</span>
                  </button>
                  <button className="transition-colors hover:text-blue-400">
                    <Share className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
      
          {/* Mock Feed Posts */}
          {MOCK_FEED_POSTS.map((mockPost, index) => (
            <div key={index} className={`${bgColor} p-4 border-b ${borderColor}`}>
              <div className="flex gap-3">
                <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
                  <span className="text-white font-semibold text-sm">{mockPost.username.charAt(0).toUpperCase()}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <span className={`font-bold ${textColor} truncate max-w-[80px]`}>{mockPost.username}</span>
                      {index === 1 && <BadgeCheck className="w-4 h-4 text-yellow-500 flex-shrink-0" fill="currentColor" />}
                      <span className={`${secondaryTextColor} truncate max-w-[100px]`}>@{mockPost.username.toLowerCase()}</span>
                      <span className={`${secondaryTextColor} flex-shrink-0`}>· {mockPost.time}</span>
                    </div>
                    <button className={`${secondaryTextColor} ${isDark ? 'hover:text-white' : 'hover:text-gray-900'} flex-shrink-0`}>
                      <MoreHorizontal className="w-5 h-5" />
                    </button>
                  </div>
                  <p className={`whitespace-pre-wrap break-words ${textColor} mb-3`}>
                    {mockPost.text}
                  </p>
                  
                  {/* Media */}
                  {mockPost.imageUrl && (
                    <div className={`rounded-2xl overflow-hidden border ${borderColor}`}>
                      <div className={`relative ${mediaBg} aspect-video`}>
                        <Image
                          src={mockPost.imageUrl}
                          alt=""
                          fill
                          className="object-cover"
                          sizes="(max-width: 600px) 300px, 300px"
                        />
                      </div>
                    </div>
                  )}
                  {mockPost.videoUrl && (
                    <div>
                      <div className={`rounded-2xl overflow-hidden border ${borderColor}`}>
                        <div className={`relative ${mediaBg} aspect-video`}>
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
                      <div className={`${secondaryTextColor} text-sm mt-2`}>From {mockPost.username.toLowerCase()}.com</div>
                    </div>
                  )}
                  
                  <div className={`flex items-center justify-between mt-3 ${secondaryTextColor}`}>
                    <button className="flex items-center gap-2 transition-colors hover:text-blue-400">
                      <MessageCircle className="w-5 h-5" />
                      <span className="text-sm">{index === 0 ? '562' : index === 1 ? '156' : '42'}</span>
                    </button>
                    <button className="flex items-center gap-2 transition-colors hover:text-green-400">
                      <Repeat2 className="w-5 h-5" />
                      <span className="text-sm">{index === 0 ? '334' : index === 1 ? '645' : '87'}</span>
                    </button>
                    <button className="flex items-center gap-2 transition-colors hover:text-pink-500">
                      <Heart className="w-5 h-5" />
                      <span className="text-sm">{index === 0 ? '1.6K' : index === 1 ? '17K' : '234'}</span>
                    </button>
                    <button className="flex items-center gap-2 transition-colors hover:text-blue-400">
                      <BarChart3 className="w-5 h-5" />
                      <span className="text-sm">{index === 0 ? '67K' : index === 1 ? '1.2M' : '5.3K'}</span>
                    </button>
                    <button className="transition-colors hover:text-blue-400">
                      <Share className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Navigation - Fixed */}
        <div className={`${bgColor} border-t ${borderColor} px-4 py-2 pb-safe sticky z-30`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
          <div className="flex items-center justify-around">
            <button className={`p-2 transition-colors ${hoverBgColor} rounded-full`}>
              <Home className={`w-6 h-6 ${textColor}`} fill="currentColor" />
            </button>
            <button className={`p-2 transition-colors ${hoverBgColor} rounded-full`}>
              <Search className={`w-6 h-6 ${secondaryTextColor}`} />
            </button>
            <button className={`p-2 transition-colors ${hoverBgColor} rounded-full`}>
              <Image src="/grok--v2.jpg" alt="Grok" width={24} height={24} className="rounded-full" />
            </button>
            <button className={`p-2 transition-colors ${hoverBgColor} rounded-full`}>
              <Bell className={`w-6 h-6 ${secondaryTextColor}`} />
            </button>
            <button className={`p-2 transition-colors ${hoverBgColor} rounded-full`}>
              <Mail className={`w-6 h-6 ${secondaryTextColor}`} />
            </button>
          </div>
        </div>
        
      {/* Floating Action Button */}
      <button className="absolute bottom-20 right-4 bg-blue-500 hover:bg-blue-600 rounded-full p-4 shadow-lg transition-colors">
        <Plus className="w-6 h-6 text-white" />
      </button>
    </div>
  )
})
