'use client'

import React from 'react'
import { X, Check } from 'lucide-react'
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
  activePlatformTab: string | null
  baseContent: string
  onPlatformTabChange: (platformId: string) => void
}

/**
 * Platform tabs component - just the tabs, no textarea.
 * Used when showing TextSuggestionsView with platform optimization enabled.
 */
export function PlatformTabsOnly({
  selectedPlatforms,
  socialAccounts,
  platformTexts,
  activePlatformTab,
  baseContent,
  onPlatformTabChange,
}: PlatformTabsOnlyProps) {
  const t = useTranslations('compose.platformOptimization')

  // Get selected accounts
  const selectedAccounts = selectedPlatforms
    .map(platformId => socialAccounts.find(acc => acc.id === platformId))
    .filter((acc): acc is SocialAccount => acc !== undefined)

  // Check if platform has custom text (different from base)
  const hasCustomText = (accountId: string) => {
    const account = socialAccounts.find(acc => acc.id === accountId)
    const platformKey = account?.platform.toLowerCase()
    const text = platformKey ? platformTexts[platformKey] : undefined
    return text !== undefined && text !== baseContent
  }

  if (selectedAccounts.length === 0) {
    return null
  }

  return (
    <div className="flex items-center gap-2 flex-wrap mb-3">
      <TooltipProvider delayDuration={300}>
        {selectedAccounts.map((account) => {
          // Check if this account's tab is active
          const isActive = activePlatformTab === account.id ||
            activePlatformTab?.toLowerCase() === account.platform.toLowerCase() ||
            (!activePlatformTab && selectedAccounts[0]?.id === account.id)
          const hasCustom = hasCustomText(account.id)
          const platform = account.platform.toLowerCase() as Platform
          const limit = PLATFORM_TEXT_LIMITS[platform] || 3000
          const platformKey = account.platform.toLowerCase()
          const text = platformKey in platformTexts ? platformTexts[platformKey] : baseContent
          const isOver = text.length > limit
          const isEmpty = !text || text.trim().length === 0
          const hasError = isOver || isEmpty

          return (
            <Tooltip key={account.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onPlatformTabChange(account.id)}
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
                  {/* Status indicator */}
                  <div className={cn(
                    "absolute top-0 right-0 w-5 h-5 rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-md z-20",
                    hasError
                      ? "bg-red-500"
                      : hasCustom
                        ? "bg-green-500"
                        : "bg-palette-orange"
                  )}>
                    {hasError ? (
                      <X className="h-3 w-3 text-white" />
                    ) : (
                      <Check className="h-3 w-3 text-white" />
                    )}
                  </div>
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-gray-900 text-white border-gray-800">
                <p className="text-xs">
                  {account.accountName || account.platform}
                  {hasCustom && !hasError && ` - ${t('customized')}`}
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
