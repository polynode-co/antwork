'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share, Loader2 } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { useVideoHandling } from './use-video-handling'
import { renderTextWithLinks } from './render-text-with-links'
import { getMockContent, MOCK_FEED_POSTS, getAvatarColor } from './mock-content'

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

export function XPreview({ post, account, mediaTypes, theme = 'light' }: XPreviewProps) {
  const mockContent = getMockContent('x')
  const hasUserContent = post.content?.text && post.content.text.trim().length > 0
  const displayContent = hasUserContent ? post.content.text : ('text' in mockContent ? mockContent.text : '')
  const mediaUrls = post.content?.mediaUrls || []
  const userName = account.accountName
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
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

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} p-4`}>
      <div className="flex gap-3">
        <Avatar className="w-12 h-12">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-palette-navy text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-1">
            <span className={`font-bold ${isDark ? 'text-white' : 'text-palette-navy'}`}>{userName}</span>
            <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>@{userHandle}</span>
          </div>
          <p className={`whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-palette-navy'}`}>
            {renderTextWithLinks(displayContent, isDark)}
          </p>

          {/* Link Preview - Only show the last URL (not when media is attached) */}
          {hasLinks && lastUrl && !hasMedia && (
            <div className={`border rounded-2xl overflow-hidden mt-3 transition-colors cursor-pointer ${isDark ? 'border-gray-700 hover:bg-gray-800' : 'border-gray-200 hover:bg-gray-50'}`}>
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
                    <div className="w-20 bg-black flex items-center justify-center flex-shrink-0">
                      <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center">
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
                  <div className="w-20 bg-black flex items-center justify-center flex-shrink-0">
                    <div className="w-10 h-10 bg-gray-800 rounded-full flex items-center justify-center">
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
          
          {/* Videos */}
          {hasVideos && (
            <div className="mt-3 rounded-2xl overflow-hidden border border-gray-200">
              {videoUrls.map((url, index) => {
                const videoUrl = videoSignedUrls.get(url) || url
                const isLoading = videoLoadingStates.get(url) ?? false
                return (
                  <div key={`video-${index}`} className="relative bg-gray-100 aspect-video">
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
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* Images */}
          {hasImages && (
            <div className={`mt-3 rounded-2xl overflow-hidden border border-gray-200 ${
              imageUrls.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
            }`}>
              {imageUrls.slice(0, 4).map((url, index) => (
                <div key={index} className="relative bg-gray-100 aspect-video">
                  <Image
                    src={url}
                    alt=""
                    fill
                    className="object-cover"
                    sizes="(max-width: 600px) 300px, 300px"
                  />
                </div>
              ))}
            </div>
          )}

          <div className={`flex items-center justify-between mt-3 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <MessageCircle className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-green-400' : 'hover:text-green-500'}`}>
              <Repeat2 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-red-400' : 'hover:text-red-500'}`}>
              <Heart className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <BarChart3 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className={`transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
              <Share className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-black border-t border-gray-800' : 'bg-white border-t border-gray-200'} p-4`}>
          <div className="flex gap-3">
            <div className={`w-12 h-12 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
              <span className="text-white font-semibold">{mockPost.username.charAt(0).toUpperCase()}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1 mb-1">
                <span className={`font-bold ${isDark ? 'text-white' : 'text-palette-navy'}`}>{mockPost.username}</span>
                <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>@{mockPost.username}</span>
                <span className={isDark ? 'text-gray-400' : 'text-gray-500'}>• {mockPost.time}</span>
              </div>
              <p className={`whitespace-pre-wrap break-words ${isDark ? 'text-white' : 'text-palette-navy'}`}>
                {mockPost.text}
              </p>
              
              {/* Media */}
              {mockPost.imageUrl && (
                <div className="mt-3 rounded-2xl overflow-hidden border border-gray-200">
                  <div className="relative bg-gray-100 aspect-video">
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
                <div className="mt-3 rounded-2xl overflow-hidden border border-gray-200">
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
              
              <div className={`flex items-center justify-between mt-3 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
                  <MessageCircle className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 50)}</span>
                </button>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-green-400' : 'hover:text-green-500'}`}>
                  <Repeat2 className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 30)}</span>
                </button>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-red-400' : 'hover:text-red-500'}`}>
                  <Heart className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 100)}</span>
                </button>
                <button className={`flex items-center gap-2 transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
                  <BarChart3 className="w-5 h-5" />
                  <span className="text-sm">{Math.floor(Math.random() * 500)}</span>
                </button>
                <button className={`transition-colors ${isDark ? 'hover:text-blue-400' : 'hover:text-blue-500'}`}>
                  <Share className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

