'use client'

import React, { useState, useEffect } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Bookmark, Share2, ArrowUp, ArrowDown, MoreHorizontal, Loader2 } from 'lucide-react'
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
  const userHandle = account.accountHandle || account.accountName
  const userAvatar = account.profileImageUrl

  const { videoUrls, imageUrls, videoSignedUrls, videoLoadingStates } = useVideoHandling(mediaUrls, mediaTypes)
  const hasVideos = videoUrls.length > 0
  const hasImages = imageUrls.length > 0 && !hasVideos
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

  // Extract title and body from content
  // If content has multiple lines and first line is short, treat it as title
  const contentLines = displayContent.split('\n').filter(line => line.trim())
  const firstLine = contentLines[0] || ''
  const hasTitle = contentLines.length > 1 && firstLine.length > 0 && firstLine.length < 200
  
  const title = hasTitle ? firstLine : displayContent
  const body = hasTitle ? contentLines.slice(1).join('\n') : ''

  return (
    <div className={`${isDark ? 'bg-black' : 'bg-white'} overflow-hidden`}>
      <div className="p-3">
          {/* Header - Reddit post metadata */}
        <div className="flex items-center gap-2 mb-2">
          {/* User avatar */}
          <Avatar className="w-5 h-5 flex-shrink-0">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-green-500 text-white text-[10px] font-bold leading-none">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className={`text-xs font-medium cursor-pointer ${isDark ? 'text-white hover:text-blue-400' : 'text-gray-900 hover:text-blue-600'}`}>u/{userHandle}</span>
          <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>•</span>
          <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>1 min. ago</span>
          <div className="ml-auto">
            <button className={`transition-colors p-1 rounded ${isDark ? 'text-gray-400 hover:text-gray-300 hover:bg-gray-800' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'}`}>
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Title */}
        {hasTitle && (
          <h2 className={`text-lg font-semibold mb-2 leading-snug ${isDark ? 'text-white' : 'text-gray-900'}`}>
            {title}
          </h2>
        )}

        {/* Body Text */}
        {(body || !hasTitle) && (
          <div className={`text-[15px] whitespace-pre-wrap break-words mb-3 leading-relaxed ${isDark ? 'text-gray-200' : 'text-gray-800'}`}>
            {renderTextWithLinks(body || displayContent, isDark)}
          </div>
        )}

        {/* Link Preview - Only show the last URL (not when media is attached) */}
        {hasLinks && lastUrl && !hasMedia && (
          <div className={`border rounded-md overflow-hidden mb-3 transition-colors cursor-pointer ${isDark ? 'border-gray-700 hover:bg-gray-800' : 'border-gray-300 hover:bg-gray-50'}`}>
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
                  <div className="w-20 bg-orange-100 flex items-center justify-center flex-shrink-0">
                    <div className="w-10 h-10 bg-orange-500 rounded-full flex items-center justify-center">
                      <span className="text-white font-semibold text-sm">
                        {(linkMetadata.siteName || getSiteName(getDomain(lastUrl))).charAt(0).toUpperCase()}
                      </span>
                    </div>
                  </div>
                )}
                {/* Right side - content */}
                <div className={`flex-1 p-3 min-w-0 ${isDark ? 'bg-gray-800' : 'bg-white'}`}>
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
                <div className="w-20 bg-orange-100 flex items-center justify-center flex-shrink-0">
                  <div className="w-10 h-10 bg-orange-500 rounded-full flex items-center justify-center">
                    <span className="text-white font-semibold text-sm">
                      {getSiteName(getDomain(lastUrl)).charAt(0).toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className={`flex-1 p-3 ${isDark ? 'bg-gray-800' : 'bg-white'}`}>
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
          <div className="mb-3 rounded-md overflow-hidden">
            {videoUrls.map((url, index) => {
              const videoUrl = videoSignedUrls.get(url) || url
              const isLoading = videoLoadingStates.get(url) ?? false
              return (
                <div key={`video-${index}`} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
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
          <div className="mb-3 rounded-md overflow-hidden">
            {imageUrls.map((url, index) => (
              <div key={index} className="relative bg-gray-100 mb-2 last:mb-0 aspect-video">
                <Image
                  src={url}
                  alt=""
                  fill
                  className="object-cover"
                  sizes="(max-width: 600px) 500px, 500px"
                />
              </div>
            ))}
          </div>
        )}

        {/* Footer Actions - Reddit style */}
        <div className="flex items-center gap-1 pt-2">
          {/* Vote buttons - combined into single chip with separate clickable arrows */}
          <div className={`flex items-center gap-0 rounded px-2 py-1.5 transition-colors ${isDark ? 'hover:bg-gray-800' : 'hover:bg-gray-100'}`}>
            <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400 hover:text-orange-500' : 'text-gray-600 hover:text-orange-600'}`}>
              <ArrowUp className="w-4 h-4" />
            </button>
            <span className={`text-xs font-semibold px-1.5 min-w-[20px] text-center ${isDark ? 'text-white' : 'text-gray-900'}`}>1</span>
            <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400 hover:text-blue-400' : 'text-gray-600 hover:text-blue-600'}`}>
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
          
          {/* Comments */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <MessageCircle className="w-4 h-4" />
            <span className="text-xs font-medium">0</span>
          </button>
          
          {/* Save */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <Bookmark className="w-4 h-4" />
          </button>
          
          {/* Share */}
          <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400 hover:text-gray-300' : 'hover:bg-gray-100 text-gray-600 hover:text-gray-900'}`}>
            <Share2 className="w-4 h-4" />
            <span className="text-xs font-medium">Share</span>
          </button>
        </div>
      </div>
      
      {/* Mock Feed Posts */}
      {MOCK_FEED_POSTS.map((mockPost, index) => (
        <div key={index} className={`${isDark ? 'bg-gray-900 border-t border-gray-800' : 'bg-white border-t border-gray-200'} p-4`}>
          <div className="flex gap-3">
            <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarColor(mockPost.username)} flex items-center justify-center flex-shrink-0`}>
              <span className="text-white font-semibold text-sm">{mockPost.username.charAt(0).toUpperCase()}</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="mb-1">
                <div className="flex items-baseline gap-1">
                  <span className={`text-xs font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>r/community</span>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>• Posted by</span>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>u/{mockPost.username}</span>
                  <span className={`text-xs ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>• {mockPost.time}</span>
                </div>
              </div>
              <p className={`text-sm font-medium mb-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>
                {mockPost.text}
              </p>
              
              {/* Media */}
              {mockPost.imageUrl && (
                <div className="mb-3 rounded-md overflow-hidden">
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
                <div className="mb-3 rounded-md overflow-hidden">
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
              
              <div className="flex items-center gap-1">
                <div className={`flex items-center gap-0 rounded px-2 py-1.5 transition-colors ${isDark ? 'bg-gray-800' : 'bg-gray-100'}`}>
                  <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <span className={`text-xs font-semibold px-1.5 min-w-[20px] text-center ${isDark ? 'text-white' : 'text-gray-900'}`}>
                    {Math.floor(Math.random() * 500)}
                  </span>
                  <button className={`p-0.5 rounded transition-colors ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
                <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}>
                  <MessageCircle className="w-4 h-4" />
                  <span className="text-xs font-medium">{Math.floor(Math.random() * 100)}</span>
                </button>
                <button className={`flex items-center gap-1.5 px-2 py-1.5 rounded transition-colors ${isDark ? 'hover:bg-gray-800 text-gray-400' : 'hover:bg-gray-100 text-gray-600'}`}>
                  <Share2 className="w-4 h-4" />
                  <span className="text-xs font-medium">Share</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

