'use client'

import React, { useState, useRef, useEffect } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { renderBoldText } from '@/lib/utils'
import Image from 'next/image'
import { Calendar, Clock, Target, ExternalLink, FileText } from 'lucide-react'
import { getImageUrl } from '@/lib/image-utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'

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
  const { currentWorkspace } = useWorkspace()
  const router = useRouter()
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
    
    // Position below the element by default, adjust if too close to bottom
    let top = rect.bottom + scrollY + 8
    let left = rect.left + scrollX + rect.width / 2
    
    // Check if preview would go off screen to the right
    const previewWidth = 320 // Approximate width of preview
    if (left + previewWidth > window.innerWidth + scrollX) {
      left = rect.right + scrollX - previewWidth
    }
    
    // Check if preview would go off screen to the left
    if (left < scrollX) {
      left = scrollX + 8
    }
    
    // Check if preview would go off screen to the bottom
    const previewHeight = 400 // Approximate height
    if (top + previewHeight > window.innerHeight + scrollY) {
      // Show above instead
      top = rect.top + scrollY - previewHeight - 8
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
          className="fixed z-50 pointer-events-auto"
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
                {currentWorkspace?.id && post.id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      router.push(`/workspace/${currentWorkspace.id}/posts/${post.id}`)
                    }}
                    className="h-6 w-6 flex items-center justify-center text-gray-600 hover:text-palette-navy hover:bg-gray-100 rounded transition-colors"
                    title="Open in dedicated page"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </button>
                )}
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
                    // Determine media type from URL
                    const urlLower = url.toLowerCase()
                    const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)
                    const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)
                    
                    // Use proxy endpoint for Firebase Storage URLs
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
  const { currentWorkspace } = useWorkspace()
  const router = useRouter()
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
    
    // Position below the element by default, adjust if too close to bottom
    let top = rect.bottom + scrollY + 8
    let left = rect.left + scrollX + rect.width / 2
    
    const previewWidth = 320
    const previewHeight = 400
    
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
    
    // Check if preview would go off screen to the bottom
    if (top + previewHeight > window.innerHeight + scrollY) {
      // Show above instead
      top = rect.top + scrollY - previewHeight - 8
      // If still off screen at top, show below anyway
      if (top < scrollY) {
        top = rect.bottom + scrollY + 8
      }
    }
    
    // Ensure top is not negative
    if (top < scrollY + 8) {
      top = scrollY + 8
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
          className="fixed z-50 pointer-events-auto"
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
                {currentWorkspace?.id && post.id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      router.push(`/workspace/${currentWorkspace.id}/posts/${post.id}`)
                    }}
                    className="h-6 w-6 flex items-center justify-center text-gray-600 hover:text-palette-navy hover:bg-gray-100 rounded transition-colors"
                    title="Open in dedicated page"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </button>
                )}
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
                    // Determine media type from URL
                    const urlLower = url.toLowerCase()
                    const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)
                    const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)
                    
                    // Use proxy endpoint for Firebase Storage URLs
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
