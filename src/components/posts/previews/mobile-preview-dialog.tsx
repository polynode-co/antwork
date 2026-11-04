'use client'

import React, { useState, useEffect, useMemo } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { MobilePhoneFrame } from '@/components/posts/previews/platform-previews/mobile-phone-frame'
import {
  XPreview,
  LinkedInPreview,
  FacebookPreview,
  ThreadsPreview,
  InstagramPreview,
  YouTubePreview,
  PinterestPreview,
  BlueskyPreview,
  DiscordPreview,
  MastodonPreview,
  TelegramPreview,
  GoogleBusinessPreview,
  SlackPreview,
  TikTokPreview
} from '@/components/posts/previews/platform-previews'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { getPostPlatformAccounts } from '../shared/table-utils'

interface MobilePreviewDialogProps {
  post: ScheduledPost | null
  platform?: string | null
  account?: SocialAccount | null
  platformAccounts?: Array<{ platform: string; account: SocialAccount | null }> // All platform accounts for this post
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function MobilePreviewDialog({ 
  post, 
  platform: initialPlatform,
  account: initialAccount,
  platformAccounts: providedPlatformAccounts,
  open, 
  onOpenChange
}: MobilePreviewDialogProps) {
  const { socialAccounts } = useSocialAccounts()
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light')
  const [selectedPlatform, setSelectedPlatform] = useState<string | null>(null)
  const [selectedAccount, setSelectedAccount] = useState<SocialAccount | null>(null)

  // Get all platform accounts for this post
  const allPlatformAccounts = useMemo(() => {
    if (providedPlatformAccounts && providedPlatformAccounts.length > 0) {
      return providedPlatformAccounts
    }
    if (!post) return []
    return getPostPlatformAccounts(post, socialAccounts)
  }, [post, socialAccounts, providedPlatformAccounts])

  // Filter to only accounts that exist (not null)
  const availableAccounts = useMemo(() => {
    return allPlatformAccounts
      .filter(pa => pa.account !== null)
      .map(pa => pa.account!)
      .filter((account, index, self) => 
        index === self.findIndex(a => a.id === account.id)
      )
  }, [allPlatformAccounts])

  // Handle platform/account change
  const handlePlatformChange = (account: SocialAccount) => {
    setSelectedAccount(account)
    setSelectedPlatform(account.platform)
  }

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
      } else if (availableAccounts.length > 0) {
        // Try to find account matching the initial platform
        const account = availableAccounts.find(acc => 
          acc.platform === initialPlatform && acc.isActive
        ) || availableAccounts.find(acc => 
          acc.platform === initialPlatform
        )
        
        if (account) {
          setSelectedAccount(account)
        } else {
          // Fallback to first available account
          setSelectedAccount(availableAccounts[0])
          setSelectedPlatform(availableAccounts[0].platform)
        }
      }
      return
    }
    
    // Otherwise, auto-select first platform/account from available accounts
    if (availableAccounts.length > 0) {
      const firstAccount = availableAccounts[0]
      setSelectedPlatform(firstAccount.platform)
      setSelectedAccount(firstAccount)
    } else if (allPlatformAccounts.length > 0) {
      // If no accounts but we have platforms, use the first platform
      const firstPlatformAccount = allPlatformAccounts[0]
      setSelectedPlatform(firstPlatformAccount.platform)
    }
  }, [post, open, initialPlatform, initialAccount, availableAccounts, allPlatformAccounts])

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
      case 'youtube':
        return <YouTubePreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'pinterest':
        return <PinterestPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'bluesky':
        return <BlueskyPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'discord':
        return <DiscordPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'mastodon':
        return <MastodonPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'telegram':
        return <TelegramPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'google_business':
        return <GoogleBusinessPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'slack':
        return <SlackPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'tiktok':
        return <TikTokPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      case 'instagram':
        return <InstagramPreview post={post} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
      default:
        // All supported platforms should have dedicated previews
        console.warn(`No preview component found for platform: ${selectedPlatform}`)
        return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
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
      platform: selectedPlatform as SocialAccount['platform'],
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
          className="!fixed !right-20 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 pr-4 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none overflow-visible"
        >
          <div className="flex items-center justify-center">
            <MobilePhoneFrame
              currentAccount={minimalAccount}
              selectedAccounts={[]}
              hideSidebar={true}
              hideThemeToggle={false}
              theme={previewTheme}
              toggleTheme={handleToggleTheme}
              post={post}
            >
              {renderPlatformPreviewContent(minimalAccount)}
            </MobilePhoneFrame>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  // Determine if we should show the account selector
  // Show sidebar if: multiple accounts OR post is published for current platform (to show live URL)
  const platformStatus = selectedPlatform 
    ? post.platformStatus?.[selectedPlatform as keyof typeof post.platformStatus]
    : undefined
  const isPublished = platformStatus === 'success' || 
    (typeof platformStatus === 'object' && 
     platformStatus !== null && 
     'status' in platformStatus && 
     (platformStatus as { status: string }).status === 'success')
  const showAccountSelector = availableAccounts.length > 1 || isPublished

  // Instagram preview includes its own MobilePhoneFrame, so render it separately
  if (selectedPlatform === 'instagram') {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent 
          className="!fixed !right-20 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 pr-4 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none overflow-visible"
        >
          <div className="flex items-center justify-center">
            <InstagramPreview 
              post={post} 
              account={accountToUse} 
              mediaTypes={mediaTypesMap} 
              theme={previewTheme}
              toggleTheme={handleToggleTheme}
              selectedAccounts={showAccountSelector ? availableAccounts : []}
              onPlatformChange={showAccountSelector ? handlePlatformChange : undefined}
            />
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="!fixed !right-20 !top-1/2 !-translate-y-1/2 !left-auto !translate-x-0 w-auto max-w-[90vw] rounded-lg p-0 pr-4 data-[state=closed]:translate-x-full data-[state=open]:translate-x-0 border-0 bg-transparent shadow-none overflow-visible"
      >
        {/* Preview Content */}
        <div className="flex items-center justify-center overflow-visible">
          <MobilePhoneFrame
            currentAccount={accountToUse}
            selectedAccounts={showAccountSelector ? availableAccounts : []}
            hideSidebar={!showAccountSelector}
            hideThemeToggle={false}
            theme={previewTheme}
            toggleTheme={handleToggleTheme}
            onPlatformChange={showAccountSelector ? handlePlatformChange : undefined}
            post={post}
          >
            {renderPlatformPreviewContent(accountToUse)}
          </MobilePhoneFrame>
        </div>
      </DialogContent>
    </Dialog>
  )
}

