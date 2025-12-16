'use client'

import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { XPreview, LinkedInPreview, FacebookPreview, ThreadsPreview, RedditPreview, InstagramPreview, YouTubePreview, PinterestPreview, TikTokPreview } from '@/components/posts/previews/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/previews/platform-previews/mobile-phone-frame'
import { detectMediaTypeFromPath } from '@/lib/platforms/client'

interface MobilePreviewProps {
  post: ScheduledPost
  socialAccounts: SocialAccount[]
  selectedPlatformForView?: string
  theme: 'light' | 'dark'
  onThemeChange: (theme: 'light' | 'dark') => void
  isVisible: boolean
  onToggleVisibility: () => void
  hideCollapseButton?: boolean
}

export function MobilePreview({
  post,
  socialAccounts,
  selectedPlatformForView,
  theme,
  onThemeChange,
  isVisible,
  onToggleVisibility,
  hideCollapseButton = false,
}: MobilePreviewProps) {
  // Check if there are any platforms selected and they correspond to active accounts
  const hasValidPlatforms = React.useMemo(() => {
    if (!post.platforms || post.platforms.length === 0) {
      return false
    }
    // Check if at least one platform in the array corresponds to an active account
    return post.platforms.some(platformOrId => {
      // Check if it's an account ID
      const accountById = socialAccounts.find(acc => acc.id === platformOrId && acc.isActive)
      if (accountById) return true
      // Check if it's a platform name
      const accountByPlatform = socialAccounts.find(acc => 
        acc.platform.toLowerCase() === platformOrId.toLowerCase() && acc.isActive
      )
      return !!accountByPlatform
    })
  }, [post.platforms, socialAccounts])

  // Get account for preview - only if there are valid platforms selected
  const getAccountForPreview = (): SocialAccount | null => {
    // If no valid platforms are selected, don't return any account
    // Even if selectedPlatformForView is set, we need valid platforms first
    if (!hasValidPlatforms) {
      return null
    }

    if (selectedPlatformForView) {
      // Only use selectedPlatformForView if it matches one of the selected platforms
      const matchesSelectedPlatform = post.platforms.some(platformOrId => {
        if (platformOrId === selectedPlatformForView) return true
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        return account?.id === selectedPlatformForView || account?.platform.toLowerCase() === selectedPlatformForView.toLowerCase()
      })
      
      if (matchesSelectedPlatform) {
        const accountById = socialAccounts.find(acc => acc.id === selectedPlatformForView && acc.isActive)
        if (accountById) {
          return accountById
        }
        const platformAccounts = socialAccounts.filter(acc => 
          acc.platform.toLowerCase() === selectedPlatformForView.toLowerCase() && acc.isActive
        )
        return platformAccounts[0] || null
      }
      // If selectedPlatformForView doesn't match any selected platform, ignore it
    }
    
    const firstAccountId = post.platforms.find(platformOrId => {
      return socialAccounts.some(acc => acc.id === platformOrId && acc.isActive)
    })
    
    if (firstAccountId) {
      const account = socialAccounts.find(acc => acc.id === firstAccountId && acc.isActive)
      if (account) return account
    }
    
    // Fallback: find first account that matches one of the selected platforms
    for (const platformOrId of post.platforms) {
      const accountByPlatform = socialAccounts.find(acc => 
        acc.platform.toLowerCase() === platformOrId.toLowerCase() && acc.isActive
      )
      if (accountByPlatform) return accountByPlatform
    }
    
    return null
  }

  const account = getAccountForPreview()

  const mediaTypesMap = React.useMemo(() => {
    const map = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
    if (post.content?.mediaUrls) {
      post.content.mediaUrls.forEach(url => {
        // Check if it's a blob URL - don't set type in map, let useVideoHandling hook detect it
        // The hook will fetch the blob and check its MIME type
        if (url.startsWith('blob:')) {
          // Don't add blob URLs to the map - let the hook handle detection
          return
        }
        
        // Extract path from Firebase Storage URL or use URL directly
        const pathMatch = url.match(/\/o\/(.+?)(\?|$)/) || url.match(/storage\.googleapis\.com\/(.+?)(\?|$)/)
        const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
        
        // Use centralized media type detection
        const detectedType = detectMediaTypeFromPath(path) || detectMediaTypeFromPath(url)
        
        let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
        if (detectedType === 'video') {
          mediaType = 'video'
        } else if (detectedType === 'image' || detectedType === 'gif') {
          mediaType = 'image'
        } else if (detectedType === 'document' || path.toLowerCase().includes('.pdf') || url.toLowerCase().includes('.pdf')) {
          mediaType = 'pdf'
        } else {
          // Fallback: check for MIME type indicators in URL
          const urlLower = url.toLowerCase()
          const pathLower = path.toLowerCase()
          
          // Check for video indicators
          if (urlLower.includes('video/') || 
              urlLower.includes('contenttype=video') || 
              urlLower.includes('contenttype%3dvideo') ||
              pathLower.includes('.mp4') ||
              pathLower.includes('.mov') ||
              pathLower.includes('.avi') ||
              pathLower.includes('.webm') ||
              pathLower.includes('.mkv')) {
            mediaType = 'video'
          } else if (urlLower.includes('image/') || urlLower.includes('contenttype=image') || urlLower.includes('contenttype%3dimage')) {
            mediaType = 'image'
          } else if (urlLower.includes('application/pdf') || urlLower.includes('contenttype=application/pdf') || urlLower.includes('contenttype%3dapplication%2fpdf')) {
            mediaType = 'pdf'
          }
        }
        
        map.set(url, mediaType)
      })
    }
    return map
  }, [post.content?.mediaUrls])

  const handleToggleTheme = () => {
    onThemeChange(theme === 'light' ? 'dark' : 'light')
  }

  // If no valid platforms are selected, show a message instead of preview
  if (!hasValidPlatforms) {
    return (
      <>
        {isVisible && (
          <div className="hidden lg:block flex-shrink-0 sticky top-0 transition-all duration-300 ml-16">
            <div className="flex justify-end relative">
              {!hideCollapseButton && (
                <div className="absolute -left-16 top-1/2 -translate-y-1/2 z-20">
                  <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
                    <button
                      onClick={onToggleVisibility}
                      className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                      aria-label="Hide preview"
                    >
                      <ChevronRight className="h-5 w-5 text-gray-500" />
                    </button>
                  </div>
                </div>
              )}
              {/* Phone frame wrapper with black screen */}
              <div className="relative w-[375px] h-[812px] bg-gray-900 rounded-[3rem] p-2 shadow-2xl">
                {/* Phone bezel */}
                <div className="w-full h-full bg-black rounded-[2.5rem] overflow-hidden relative">
                  {/* Status bar */}
                  <div className="absolute top-0 left-0 right-0 h-8 bg-black z-10 flex items-center justify-between px-6 text-white text-xs">
                    <span>9:41</span>
                    <div className="flex items-center gap-1">
                      <div className="w-4 h-1.5 border border-white rounded-sm"></div>
                      <div className="w-1 h-1.5 bg-white rounded-full"></div>
                    </div>
                  </div>
                  {/* Black screen with message */}
                  <div className="w-full h-full bg-black flex items-center justify-center pt-8">
                    <div className="text-center px-6">
                      <p className="text-white text-lg font-medium mb-2">Select a target platform</p>
                      <p className="text-gray-400 text-sm">Choose at least one platform to see the preview</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        {!isVisible && (
          <div className="hidden lg:flex items-center justify-center fixed right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
            <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
              <button
                onClick={onToggleVisibility}
                className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                aria-label="Show preview"
              >
                <ChevronLeft className="h-5 w-5 text-gray-500" />
              </button>
            </div>
          </div>
        )}
      </>
    )
  }

  if (!account) {
    return (
      <div className="text-sm text-gray-500 p-4 bg-gray-50 rounded-lg border border-gray-200">
        No active account found
      </div>
    )
  }

  if (account.platform === 'instagram') {
    return (
      <>
        {isVisible && (
          <div className="hidden lg:block flex-shrink-0 sticky top-0 transition-all duration-300 ml-16">
            <div className="flex justify-end relative">
              <div className="absolute -left-16 top-1/2 -translate-y-1/2 z-20">
                <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
                  <button
                    onClick={onToggleVisibility}
                    className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                    aria-label="Hide preview"
                  >
                    <ChevronRight className="h-5 w-5 text-gray-500" />
                  </button>
                </div>
              </div>
              <InstagramPreview
                post={post}
                account={account}
                mediaTypes={mediaTypesMap}
                theme={theme}
                selectedAccounts={[]}
                onPlatformChange={() => {}}
                toggleTheme={handleToggleTheme}
              />
            </div>
          </div>
        )}
        {!isVisible && !hideCollapseButton && (
          <div className="hidden lg:flex items-center justify-center fixed right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
            <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
              <button
                onClick={onToggleVisibility}
                className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                aria-label="Show preview"
              >
                <ChevronLeft className="h-5 w-5 text-gray-500" />
              </button>
            </div>
          </div>
        )}
      </>
    )
  }

  const renderContent = () => {
    switch (account.platform) {
      case 'x':
        return <XPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'linkedin':
        return <LinkedInPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'facebook':
        return <FacebookPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'threads':
        return <ThreadsPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'reddit':
        return <RedditPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'youtube':
        return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'pinterest':
        return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      case 'tiktok':
        return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={theme} />
      default:
        console.warn(`No preview component found for platform: ${account.platform}`)
        return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
    }
  }

  return (
    <>
      {isVisible && (
        <div className="hidden lg:block flex-shrink-0 sticky top-0 transition-all duration-300 ml-16">
          <div className="flex justify-end relative">
            {!hideCollapseButton && (
              <div className="absolute -left-16 top-1/2 -translate-y-1/2 z-20">
                <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
                  <button
                    onClick={onToggleVisibility}
                    className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
                    aria-label="Hide preview"
                  >
                    <ChevronRight className="h-5 w-5 text-gray-500" />
                  </button>
                </div>
              </div>
            )}
            <MobilePhoneFrame
              currentAccount={account}
              selectedAccounts={[]}
              hideSidebar={true}
              hideThemeToggle={false}
              theme={theme}
              toggleTheme={handleToggleTheme}
              onPlatformChange={() => {}}
              post={post}
            >
              {renderContent()}
            </MobilePhoneFrame>
          </div>
        </div>
      )}
      {!isVisible && !hideCollapseButton && (
        <div className="hidden lg:flex items-center justify-center fixed right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-20">
          <div className="relative h-10 w-10 rounded-full bg-white border border-gray-300 shadow-lg overflow-hidden">
            <button
              onClick={onToggleVisibility}
              className="w-full h-full hover:bg-gray-50 transition-colors flex items-center justify-center"
              aria-label="Show preview"
            >
              <ChevronLeft className="h-5 w-5 text-gray-500" />
            </button>
          </div>
        </div>
      )}
    </>
  )
}

