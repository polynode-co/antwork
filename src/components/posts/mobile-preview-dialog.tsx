'use client'

import React, { useState, useEffect } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { MobilePhoneFrame } from '@/components/posts/platform-previews/mobile-phone-frame'
import {
  XPreview,
  LinkedInPreview,
  FacebookPreview,
  ThreadsPreview,
  GenericPreview,
  RedditPreview,
  InstagramPreview,
  YouTubePreview,
  PinterestPreview,
  TikTokPreview
} from '@/components/posts/platform-previews'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'

interface MobilePreviewDialogProps {
  post: ScheduledPost | null
  platform?: string | null
  account?: SocialAccount | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function MobilePreviewDialog({ 
  post, 
  platform: initialPlatform,
  account: initialAccount,
  open, 
  onOpenChange
}: MobilePreviewDialogProps) {
  const { socialAccounts } = useSocialAccounts()
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light')
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null)
  const [selectedAccount, setSelectedAccount] = useState<SocialAccount | null>(null)

  // Reset state when dialog closes
  useEffect(() => {
    if (!open) {
      setPreviewTheme('light')
      setSelectedPlatform(null)
      setSelectedAccount(null)
    }
  }, [open])

  // Set initial platform and account when post changes
  useEffect(() => {
    if (!post || !open) return
    
    // If platform and account are provided as props, use them
    if (initialPlatform) {
      setSelectedPlatform(initialPlatform)
      
      // If account is provided, use it; otherwise find one for the platform
      if (initialAccount) {
        setSelectedAccount(initialAccount)
      } else if (socialAccounts.length > 0) {
        const account = socialAccounts.find(acc => 
          acc.platform === initialPlatform && acc.isActive
        ) || socialAccounts.find(acc => 
          acc.platform === initialPlatform
        )
        
        if (account) {
          setSelectedAccount(account)
        }
      }
      return
    }
    
    // Otherwise, auto-select first platform (fallback behavior)
    if (socialAccounts.length === 0) return
    
    // Get unique platforms from post
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
    const uniquePlatforms = new Set<string>()
    
    for (const platformOrId of post.platforms) {
      if (supportedPlatforms.includes(platformOrId)) {
        uniquePlatforms.add(platformOrId)
      } else {
        // Treat as account ID and look up
        const account = socialAccounts.find(acc => acc.id === platformOrId)
        if (account && account.platform) {
          uniquePlatforms.add(account.platform)
        }
      }
    }
    
    const platformsArray = Array.from(uniquePlatforms)
    if (platformsArray.length > 0) {
      const firstPlatform = platformsArray[0]
      setSelectedPlatform(firstPlatform)
      
      // Find account for this platform
      const account = socialAccounts.find(acc => 
        acc.platform === firstPlatform && acc.isActive
      ) || socialAccounts.find(acc => 
        acc.platform === firstPlatform
      )
      
      if (account) {
        setSelectedAccount(account)
      }
    }
  }, [post, socialAccounts, open, initialPlatform, initialAccount])

  if (!post || !selectedPlatform) {
    return null
  }
  
  // Create media types mapping for preview
  const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
  if (post.content?.mediaUrls) {
    post.content.mediaUrls.forEach(url => {
      // Determine media type from URL/file extension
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
    setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')
  }

  // Render platform-specific preview content
  const renderPlatformPreviewContent = (account: SocialAccount) => {
    switch (selectedPlatform) {
      case 'x':
        return <XPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'linkedin':
        return <LinkedInPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'facebook':
        return <FacebookPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'threads':
        return <ThreadsPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'reddit':
        return <RedditPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'youtube':
        return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'pinterest':
        return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'tiktok':
        return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      default:
        return <GenericPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
    }
  }
  
  // If no account is selected but we have a platform, try to find one or use a default
  const accountToUse = selectedAccount || (socialAccounts.length > 0 
    ? socialAccounts.find(acc => acc.platform === selectedPlatform && acc.isActive) 
      || socialAccounts.find(acc => acc.platform === selectedPlatform)
    : null)
  
  if (!accountToUse) {
    // Still show preview even without account - some previews can work without account
    // But we'll create a minimal account object for compatibility
    // selectedPlatform is guaranteed to be non-null here due to the check above
    const minimalAccount: SocialAccount = {
      id: 'preview-account',
      platform: selectedPlatform as 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest',
      accountName: selectedPlatform.charAt(0).toUpperCase() + selectedPlatform.slice(1),
      accountId: '',
      workspaceId: '',
      ownerId: '',
      accountHandle: '',
      isActive: true,
      connectedAt: new Date(),
    }
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent 
          className="!fixed !right-6 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none"
        >
          <div className="flex items-center justify-center">
            <MobilePhoneFrame
              currentAccount={minimalAccount}
              selectedAccounts={[]}
              hideSidebar={true}
              hideThemeToggle={false}
              theme={previewTheme}
              toggleTheme={handleToggleTheme}
            >
              {renderPlatformPreviewContent(minimalAccount)}
            </MobilePhoneFrame>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  // Instagram preview includes its own MobilePhoneFrame, so render it separately
  if (selectedPlatform === 'instagram') {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent 
          className="!fixed !right-6 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none"
        >
          <div className="flex items-center justify-center">
            <InstagramPreview 
              post={post} 
              account={accountToUse} 
              mediaTypes={mediaTypesMap} 
              theme={previewTheme}
              toggleTheme={handleToggleTheme}
            />
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="!fixed !right-6 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none"
      >
        {/* Preview Content */}
        <div className="flex items-center justify-center">
          <MobilePhoneFrame
            currentAccount={accountToUse}
            selectedAccounts={[]}
            hideSidebar={true}
            hideThemeToggle={false}
            theme={previewTheme}
            toggleTheme={handleToggleTheme}
          >
            {renderPlatformPreviewContent(accountToUse)}
          </MobilePhoneFrame>
        </div>
      </DialogContent>
    </Dialog>
  )
}

