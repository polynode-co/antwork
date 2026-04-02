'use client'

import React from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Sun, Moon } from 'lucide-react'
import { usePreviewTheme } from './use-preview-theme'
import { SocialAccount } from '@/types/database'
import { getPlatformLogo, getPlatformDisplayName, platformLogoNeedsInvert } from '@/lib/platform-utils'

interface PreviewWithHeaderProps {
  account: SocialAccount
  children: (theme: 'light' | 'dark', toggleTheme?: () => void) => React.ReactNode
}

/**
 * Wrapper component that provides a consistent header for all preview components
 * with logo, platform name, and theme toggle button.
 * This component manages the theme state to avoid violating Rules of Hooks.
 */
export function PreviewWithHeader({ account, children }: PreviewWithHeaderProps) {
  const { theme, toggleTheme } = usePreviewTheme(account.platform)
  const isDark = theme === 'dark'
  const logoPath = getPlatformLogo(account.platform)
  const displayName = getPlatformDisplayName(account.platform)

  // For Instagram, skip header and pass toggleTheme to children
  if (account.platform === 'instagram') {
    return <>{children(theme, toggleTheme)}</>
  }

  // YouTube and TikTok need aspect ratio containers to prevent scrolling
  const needsAspectRatio = account.platform === 'youtube' || account.platform === 'tiktok'
  const aspectRatioClass = needsAspectRatio ? 'aspect-[9/16] max-h-[600px]' : ''

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {logoPath && (
          <div className="w-5 h-5 flex items-center justify-center flex-shrink-0">
            <Image
              src={logoPath}
              alt={displayName}
              width={20}
              height={20}
              className={`object-contain w-full h-full ${platformLogoNeedsInvert(account.platform) ? 'dark:invert' : ''}`}
            />
          </div>
        )}
        <h3 className="text-sm font-semibold text-gray-700 flex-1">
          {displayName}
        </h3>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          className="h-6 w-6 text-black hover:!text-black hover:!bg-transparent"
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>
      <div className={aspectRatioClass}>
        {children(theme)}
      </div>
    </div>
  )
}

