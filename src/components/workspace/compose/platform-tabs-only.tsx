'use client'

import React from 'react'
import { X, Globe } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface PlatformTabsOnlyProps {
  selectedPlatforms: string[]
  socialAccounts: SocialAccount[]
  platformTexts: Record<string, string>
  activeTab: string  // 'base' or platform name (lowercase)
  baseContent: string
  onActiveTabChange: (tab: string) => void
}

/**
 * Platform tabs component - just the tabs, no textarea.
 * Used when showing TextSuggestionsView with platform tabs.
 * Shows Base tab + platform tabs for platforms with custom content.
 */
export function PlatformTabsOnly({
  selectedPlatforms,
  socialAccounts,
  platformTexts,
  activeTab,
  baseContent,
  onActiveTabChange,
}: PlatformTabsOnlyProps) {
  const t = useTranslations('compose.platformOptimization')

  // Get selected accounts
  const selectedAccounts = selectedPlatforms
    .map(platformId => socialAccounts.find(acc => acc.id === platformId))
    .filter((acc): acc is SocialAccount => acc !== undefined)

  // Get unique platforms that have custom tabs (keys in platformTexts)
  const platformsWithTabs = Object.keys(platformTexts)

  // Check if we're on the base tab
  const isBaseTab = activeTab === 'base'

  // Get account for a platform key
  const getAccountForPlatform = (platformKey: string): SocialAccount | undefined => {
    return selectedAccounts.find(acc => acc.platform.toLowerCase() === platformKey.toLowerCase())
  }

  return (
    <div className="flex items-center gap-2 flex-wrap mb-3">
      <TooltipProvider delayDuration={300}>
        {/* Base Tab - Always visible */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onActiveTabChange('base')}
              className={cn(
                "relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer",
                isBaseTab
                  ? "bg-palette-orange text-white"
                  : "bg-gray-200 dark:bg-gray-700 text-palette-dark dark:text-palette-cream hover:bg-gray-300 dark:hover:bg-gray-600"
              )}
            >
              <Globe className="h-4 w-4" />
              {t('baseTab')}
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="bg-gray-900 text-white border-gray-800">
            <p className="text-xs">{t('baseTabTooltip')}</p>
          </TooltipContent>
        </Tooltip>

        {/* Platform Tabs */}
        {platformsWithTabs.map((platformKey) => {
          const account = getAccountForPlatform(platformKey)
          if (!account) return null

          const isActive = activeTab === platformKey
          const platform = platformKey as Platform
          const limit = PLATFORM_TEXT_LIMITS[platform] || 3000
          const text = platformTexts[platformKey] || baseContent
          const isOver = text.length > limit
          const isEmpty = !text || text.trim().length === 0
          const hasError = isOver || isEmpty

          return (
            <Tooltip key={platformKey}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onActiveTabChange(platformKey)}
                  className={cn(
                    "relative transition-all rounded-full p-0.5 cursor-pointer",
                    isActive
                      ? "opacity-100"
                      : "opacity-70 hover:opacity-100"
                  )}
                >
                  <ConnectedSocialAccount
                    account={account}
                    size="sm"
                    showConnectedDate={false}
                    hideAccountInfo={true}
                    selectable={false}
                    borderColor={isActive ? 'border-palette-orange' : undefined}
                    hideSelectedIndicator={true}
                  />
                  {/* Error indicator */}
                  {hasError && (
                    <div className="absolute top-0 right-0 w-4 h-4 rounded-full bg-red-500 flex items-center justify-center border-2 border-white dark:border-palette-dark z-20">
                      <X className="h-2.5 w-2.5 text-white" />
                    </div>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-gray-900 text-white border-gray-800">
                <p className="text-xs">
                  {account.accountName || account.platform}
                  {isEmpty && ` - ${t('textRequired')}`}
                  {isOver && ` - ${t('overLimit')}`}
                </p>
              </TooltipContent>
            </Tooltip>
          )
        })}
      </TooltipProvider>
    </div>
  )
}
