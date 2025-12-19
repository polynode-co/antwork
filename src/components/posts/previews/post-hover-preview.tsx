'use client'

import React, { useState, useRef, useEffect } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'
import Image from 'next/image'
import { Calendar, Clock, Target, FileText } from 'lucide-react'
import { getImageUrl } from '@/lib/image-utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs'

interface PostHoverPreviewProps {
  post: ScheduledPost
  campaignName?: string
  className?: string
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

// Get unique platforms from post (handles both platform names and account IDs)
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

export function PostHoverPreview({ post, campaignName, className = '' }: PostHoverPreviewProps) {
  const { socialAccounts } = useSocialAccounts()
  const [isVisible, setIsVisible] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  const handleMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    
    const rect = e.currentTarget.getBoundingClientRect()
    const scrollX = window.scrollX || window.pageXOffset
    const scrollY = window.scrollY || window.pageYOffset
    
    const previewWidth = 320 // Approximate width of preview
    const previewHeight = 400 // Approximate height
    const padding = 16 // Increased padding to ensure dot stays visible
    
    // Calculate dot position in document coordinates
    const dotTop = rect.top + scrollY
    const dotBottom = rect.bottom + scrollY
    const dotHeight = rect.height
    
    // Calculate viewport boundaries in document coordinates
    const viewportTop = scrollY
    const viewportBottom = scrollY + window.innerHeight
    
    let top: number
    let left = rect.left + scrollX + rect.width / 2
    
    // Try below first (preferred)
    const topIfBelow = dotBottom + padding
    const bottomIfBelow = topIfBelow + previewHeight
    const fitsBelow = bottomIfBelow <= viewportBottom
    
    // Try above
    const topIfAbove = dotTop - previewHeight - padding
    const fitsAbove = topIfAbove >= viewportTop
    
    if (fitsBelow) {
      // Plenty of space below - use it
      top = topIfBelow
    } else if (fitsAbove) {
      // Doesn't fit below but fits above
      top = topIfAbove
    } else {
      // Doesn't fit cleanly in either direction
      // Check which direction has more space
      const spaceBelow = viewportBottom - dotBottom
      const spaceAbove = dotTop - viewportTop
      
      if (spaceBelow >= spaceAbove) {
        // More space below - position below the dot
        top = dotBottom + padding
      } else {
        // More space above - position above the dot
        // Make sure it doesn't cover the dot
        top = Math.min(dotTop - padding - dotHeight, viewportTop + 8)
      }
    }
    
    // Absolute failsafe: ensure no overlap with dot
    if (top < dotBottom && top + previewHeight > dotTop) {
      // Would overlap - force below
      top = dotBottom + padding
    }
    
    // Check if preview would go off screen to the right
    if (left + previewWidth > window.innerWidth + scrollX) {
      left = rect.right + scrollX - previewWidth
    }
    
    // Check if preview would go off screen to the left
    if (left < scrollX) {
      left = scrollX + padding
    }
    
    setPosition({ top, left })
    setIsVisible(true)
  }

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setIsVisible(false)
    }, 150) // Small delay to allow moving mouse to preview
  }

  const handlePreviewMouseEnter = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    setIsVisible(true)
  }

  const handlePreviewMouseLeave = () => {
    setIsVisible(false)
  }

  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const uniquePlatforms = getPostPlatforms(post, socialAccounts)

  return (
    <>
      <div
        ref={containerRef}
        className={`relative ${className}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {/* This div captures hover events - children can render normally */}
        <div className="contents">{/* Children will be rendered here */}</div>
      </div>
      
      {isVisible && (
        <div
          className="fixed z-[100] pointer-events-auto"
          style={{
            top: `${position.top}px`,
            left: `${position.left}px`,
            transform: 'translateX(-50%)',
          }}
          onMouseEnter={handlePreviewMouseEnter}
          onMouseLeave={handlePreviewMouseLeave}
        >
          <div className="bg-white border border-gray-300 rounded-lg shadow-xl w-80 max-h-96 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-3 border-b border-gray-200 bg-gray-50">
              {/* First row: Date, Time, and Link icon */}
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-4 text-xs text-gray-600">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" />
                    <span className="font-bold">
                      {post.scheduledFor.toLocaleDateString('en-US', { 
                        month: 'short', 
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-3 w-3" />
                    <span className="font-bold">
                      {post.scheduledFor.toLocaleTimeString('en-US', { 
                        hour: '2-digit', 
                        minute: '2-digit',
                        hour12: true
                      })}
                    </span>
                  </div>
                </div>
              </div>
              
              {/* Second row: Platform icons */}
              <div className="flex items-center gap-2 flex-wrap">
                {uniquePlatforms.map((platform) => {
                  const logoPath = getPlatformLogo(platform)
                  return (
                    <div
                      key={platform}
                      className="flex items-center justify-center"
                      title={platform}
                    >
                      {logoPath ? (
                        <div className="w-5 h-5 flex items-center justify-center">
                          <Image
                            src={logoPath}
                            alt={platform}
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      ) : (
                        <span className="text-xs font-semibold px-2 py-0.5 bg-gray-200 rounded">
                          {platform}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              
              {/* Campaign name if available */}
              {campaignName && (
                <div className="flex items-center gap-1.5 mt-2 text-xs text-gray-600">
                  <Target className="h-3 w-3" />
                  <span className="truncate">{campaignName}</span>
                </div>
              )}
            </div>

            {/* Content */}
            <div className="p-3 flex-1 overflow-y-auto">
              <p className="text-sm text-palette-navy whitespace-pre-wrap break-words mb-3">
                {renderBoldText(post.content?.text || '')}
              </p>
              
              {/* Hashtags */}
              {post.content?.hashtags && post.content.hashtags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-3">
                  {post.content.hashtags.map((tag, idx) => (
                    <span key={idx} className="text-xs text-blue-600">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Media Preview */}
              {hasMedia && (
                <div className={`mt-2 rounded-lg overflow-hidden border border-gray-200 ${
                  post.content.mediaUrls!.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
                }`}>
                  {post.content.mediaUrls!.slice(0, 4).map((url, index) => {
                    // Extract path from Firebase Storage URL or use URL directly
                    // Firebase Storage URLs have format: .../o/path%2Fto%2Ffile.png?alt=media&token=...
                    // Proxy URLs have format: /api/image/proxy?url=... (encoded Firebase Storage URL)
                    let path = url
                    
                    // Check if it's a proxy URL - extract the original URL first
                    if (url.startsWith('/api/image/proxy?url=')) {
                      const decodedUrl = decodeURIComponent(url.split('url=')[1] || '')
                      path = decodedUrl
                    }
                    
                    // Extract path from Firebase Storage URL
                    const pathMatch = path.match(/\/o\/(.+?)(\?|$)/) || path.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                    const extractedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : path
                    
                    // Use centralized media type detection
                    const mediaType = detectMediaTypeFromPath(extractedPath) || detectMediaTypeFromPath(url)
                    const isVideo = mediaType === 'video'
                    const isImage = mediaType === 'image' || mediaType === 'gif'
                    
                    // Use proxy endpoint for Firebase Storage URLs (for images)
                    const imageUrl = isImage ? getImageUrl(url) || url : url
                    
                    return (
                      <div key={index} className="relative bg-gray-100 aspect-square">
                        {isVideo ? (
                          <video
                            src={url}
                            controls
                            className="w-full h-full object-cover"
                            preload="metadata"
                          />
                        ) : isImage ? (
                          <Image
                            src={imageUrl}
                            alt={`Post media ${index + 1}`}
                            fill
                            className="object-cover"
                            sizes="(max-width: 320px) 160px, 160px"
                            unoptimized
                            onError={(e) => {
                              const target = e.target as HTMLImageElement;
                              target.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-400">
                            <FileText className="w-6 h-6" />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// Wrapper component to make it easier to use
interface PostHoverPreviewWrapperProps {
  post: ScheduledPost
  campaignName?: string
  children: React.ReactNode
  className?: string
}

export function PostHoverPreviewWrapper({ 
  post, 
  campaignName, 
  children, 
  className = '' 
}: PostHoverPreviewWrapperProps) {
  const { socialAccounts } = useSocialAccounts()
  const [isVisible, setIsVisible] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const timeoutRef = useRef<NodeJS.Timeout | null>(null)

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  const handleMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    
    const rect = e.currentTarget.getBoundingClientRect()
    const scrollX = window.scrollX || window.pageXOffset
    const scrollY = window.scrollY || window.pageYOffset
    
    const previewWidth = 320
    const previewHeight = 400
    const padding = 16 // Increased padding to ensure dot stays visible
    
    // Calculate dot position in document coordinates
    const dotTop = rect.top + scrollY
    const dotBottom = rect.bottom + scrollY
    const dotHeight = rect.height
    
    // Calculate viewport boundaries in document coordinates
    const viewportTop = scrollY
    const viewportBottom = scrollY + window.innerHeight
    
    let top: number
    let left = rect.left + scrollX + rect.width / 2
    
    // Try below first (preferred)
    const topIfBelow = dotBottom + padding
    const bottomIfBelow = topIfBelow + previewHeight
    const fitsBelow = bottomIfBelow <= viewportBottom
    
    // Try above
    const topIfAbove = dotTop - previewHeight - padding
    const fitsAbove = topIfAbove >= viewportTop
    
    if (fitsBelow) {
      // Plenty of space below - use it
      top = topIfBelow
    } else if (fitsAbove) {
      // Doesn't fit below but fits above
      top = topIfAbove
    } else {
      // Doesn't fit cleanly in either direction
      // Check which direction has more space
      const spaceBelow = viewportBottom - dotBottom
      const spaceAbove = dotTop - viewportTop
      
      if (spaceBelow >= spaceAbove) {
        // More space below - position below the dot
        top = dotBottom + padding
      } else {
        // More space above - position above the dot
        // Make sure it doesn't cover the dot
        top = Math.min(dotTop - padding - dotHeight, viewportTop + 8)
      }
    }
    
    // Absolute failsafe: ensure no overlap with dot
    if (top < dotBottom && top + previewHeight > dotTop) {
      // Would overlap - force below
      top = dotBottom + padding
    }
    
    // Check if preview would go off screen to the right
    if (left + previewWidth / 2 > window.innerWidth + scrollX) {
      left = rect.right + scrollX - previewWidth / 2
      if (left - previewWidth / 2 < scrollX) {
        left = scrollX + previewWidth / 2
      }
    }
    
    // Check if preview would go off screen to the left
    if (left - previewWidth / 2 < scrollX) {
      left = rect.left + scrollX + previewWidth / 2
      if (left + previewWidth / 2 > window.innerWidth + scrollX) {
        left = window.innerWidth + scrollX - previewWidth / 2
      }
    }
    
    setPosition({ top, left })
    setIsVisible(true)
  }

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setIsVisible(false)
    }, 150)
  }

  const handlePreviewMouseEnter = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
    }
    setIsVisible(true)
  }

  const handlePreviewMouseLeave = () => {
    setIsVisible(false)
  }

  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const uniquePlatforms = getPostPlatforms(post, socialAccounts)

  return (
    <>
      <div
        className={`relative ${className}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        {children}
      </div>
      
      {isVisible && (
        <div
          className="fixed z-[100] pointer-events-auto"
          style={{
            top: `${position.top}px`,
            left: `${position.left}px`,
            transform: 'translateX(-50%)',
          }}
          onMouseEnter={handlePreviewMouseEnter}
          onMouseLeave={handlePreviewMouseLeave}
        >
          <div className="bg-white border border-gray-300 rounded-lg shadow-xl w-80 max-h-96 overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-3 border-b border-gray-200 bg-gray-50">
              {/* First row: Date, Time, and Link icon */}
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-4 text-xs text-gray-600">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-3 w-3" />
                    <span className="font-bold">
                      {post.scheduledFor.toLocaleDateString('en-US', { 
                        month: 'short', 
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-3 w-3" />
                    <span className="font-bold">
                      {post.scheduledFor.toLocaleTimeString('en-US', { 
                        hour: '2-digit', 
                        minute: '2-digit',
                        hour12: true
                      })}
                    </span>
                  </div>
                </div>
              </div>
              
              {/* Second row: Platform icons */}
              <div className="flex items-center gap-2 flex-wrap">
                {uniquePlatforms.map((platform) => {
                  const logoPath = getPlatformLogo(platform)
                  return (
                    <div
                      key={platform}
                      className="flex items-center justify-center"
                      title={platform}
                    >
                      {logoPath ? (
                        <div className="w-5 h-5 flex items-center justify-center">
                          <Image
                            src={logoPath}
                            alt={platform}
                            width={20}
                            height={20}
                            className="object-contain w-full h-full"
                          />
                        </div>
                      ) : (
                        <span className="text-xs font-semibold px-2 py-0.5 bg-gray-200 rounded">
                          {platform}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              
              {/* Campaign name if available */}
              {campaignName && (
                <div className="flex items-center gap-1.5 mt-2 text-xs text-gray-600">
                  <Target className="h-3 w-3" />
                  <span className="truncate">{campaignName}</span>
                </div>
              )}
            </div>

            {/* Content */}
            <div className="p-3 flex-1 overflow-y-auto">
              <p className="text-sm text-palette-navy whitespace-pre-wrap break-words mb-3">
                {renderBoldText(post.content?.text || '')}
              </p>
              
              {/* Hashtags */}
              {post.content?.hashtags && post.content.hashtags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-3">
                  {post.content.hashtags.map((tag, idx) => (
                    <span key={idx} className="text-xs text-blue-600">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Media Preview */}
              {hasMedia && (
                <div className={`mt-2 rounded-lg overflow-hidden border border-gray-200 ${
                  post.content.mediaUrls!.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
                }`}>
                  {post.content.mediaUrls!.slice(0, 4).map((url, index) => {
                    // Extract path from Firebase Storage URL or use URL directly
                    // Firebase Storage URLs have format: .../o/path%2Fto%2Ffile.png?alt=media&token=...
                    // Proxy URLs have format: /api/image/proxy?url=... (encoded Firebase Storage URL)
                    let path = url
                    
                    // Check if it's a proxy URL - extract the original URL first
                    if (url.startsWith('/api/image/proxy?url=')) {
                      const decodedUrl = decodeURIComponent(url.split('url=')[1] || '')
                      path = decodedUrl
                    }
                    
                    // Extract path from Firebase Storage URL
                    const pathMatch = path.match(/\/o\/(.+?)(\?|$)/) || path.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
                    const extractedPath = pathMatch ? decodeURIComponent(pathMatch[1]) : path
                    
                    // Use centralized media type detection
                    const mediaType = detectMediaTypeFromPath(extractedPath) || detectMediaTypeFromPath(url)
                    const isVideo = mediaType === 'video'
                    const isImage = mediaType === 'image' || mediaType === 'gif'
                    
                    // Use proxy endpoint for Firebase Storage URLs (for images)
                    const imageUrl = isImage ? getImageUrl(url) || url : url
                    
                    return (
                      <div key={index} className="relative bg-gray-100 aspect-square">
                        {isVideo ? (
                          <video
                            src={url}
                            controls
                            className="w-full h-full object-cover"
                            preload="metadata"
                          />
                        ) : isImage ? (
                          <Image
                            src={imageUrl}
                            alt={`Post media ${index + 1}`}
                            fill
                            className="object-cover"
                            sizes="(max-width: 320px) 160px, 160px"
                            unoptimized
                            onError={(e) => {
                              const target = e.target as HTMLImageElement;
                              target.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-400">
                            <FileText className="w-6 h-6" />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
