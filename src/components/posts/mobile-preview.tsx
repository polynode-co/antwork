'use client'

import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { XPreview, LinkedInPreview, FacebookPreview, ThreadsPreview, RedditPreview, InstagramPreview, YouTubePreview, PinterestPreview, TikTokPreview } from '@/components/posts/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/platform-previews/mobile-phone-frame'

interface MobilePreviewProps {
  post: ScheduledPost
  socialAccounts: SocialAccount[]
  selectedPlatformForView?: string
  theme: 'light' | 'dark'
  onThemeChange: (theme: 'light' | 'dark') => void
  isVisible: boolean
  onToggleVisibility: () => void
}

export function MobilePreview({
  post,
  socialAccounts,
  selectedPlatformForView,
  theme,
  onThemeChange,
  isVisible,
  onToggleVisibility,
}: MobilePreviewProps) {
  // Get account for preview
  const getAccountForPreview = (): SocialAccount | null => {
    if (selectedPlatformForView) {
      const accountById = socialAccounts.find(acc => acc.id === selectedPlatformForView && acc.isActive)
      if (accountById) {
        return accountById
      }
      const platformAccounts = socialAccounts.filter(acc => 
        acc.platform.toLowerCase() === selectedPlatformForView.toLowerCase() && acc.isActive
      )
      return platformAccounts[0] || null
    }
    
    const firstAccountId = post.platforms.find(platformOrId => {
      return socialAccounts.some(acc => acc.id === platformOrId && acc.isActive)
    })
    
    if (firstAccountId) {
      const account = socialAccounts.find(acc => acc.id === firstAccountId && acc.isActive)
      if (account) return account
    }
    
    return socialAccounts.find(acc => acc.isActive) || null
  }

  const account = getAccountForPreview()

  if (!account) {
    return (
      <div className="text-sm text-gray-500 p-4 bg-gray-50 rounded-lg border border-gray-200">
        No active account found
      </div>
    )
  }

  const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
  if (post.content?.mediaUrls) {
    post.content.mediaUrls.forEach(url => {
      const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
      const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
      
      let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
      
      if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)) {
        mediaType = 'image'
      } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
        mediaType = 'video'
      } else if (/\.pdf$/i.test(path)) {
        mediaType = 'pdf'
      } else {
        const urlLower = url.toLowerCase()
        if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)) {
          mediaType = 'image'
        } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)) {
          mediaType = 'video'
        } else if (/\.pdf$/i.test(urlLower)) {
          mediaType = 'pdf'
        }
      }
      
      mediaTypesMap.set(url, mediaType)
    })
  }

  const handleToggleTheme = () => {
    onThemeChange(theme === 'light' ? 'dark' : 'light')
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
            <MobilePhoneFrame
              currentAccount={account}
              selectedAccounts={[]}
              hideSidebar={true}
              hideThemeToggle={false}
              theme={theme}
              toggleTheme={handleToggleTheme}
              onPlatformChange={() => {}}
            >
              {renderContent()}
            </MobilePhoneFrame>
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

