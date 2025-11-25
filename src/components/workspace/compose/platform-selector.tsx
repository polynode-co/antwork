'use client'

import React from 'react'
import { Plus, X as XIcon, XCircle } from 'lucide-react'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface PlatformSelectorProps {
  platforms: string[]
  socialAccounts: SocialAccount[]
  displayPostId?: string
  hasPlatformTexts?: boolean
  platformTexts?: Record<string, string>
  selectedPlatformForView?: string
  onPlatformSelect?: (platformId: string) => void
  onPlatformRemove: (platformOrId: string) => void
  onPlatformAdd: (platformId: string) => void
  showAvailablePlatforms: boolean
  onToggleAvailablePlatforms: () => void
  canSelectPlatform?: (platform: string) => { canSelect: boolean; reason?: string }
}

export function PlatformSelector({
  platforms,
  socialAccounts,
  displayPostId,
  hasPlatformTexts = false,
  platformTexts,
  selectedPlatformForView,
  onPlatformSelect,
  onPlatformRemove,
  onPlatformAdd,
  showAvailablePlatforms,
  onToggleAvailablePlatforms,
  canSelectPlatform,
}: PlatformSelectorProps) {
  // Only filter by account ID to allow multiple accounts from the same platform
  const availableAccounts = socialAccounts.filter(account => 
    !platforms.includes(account.id)
  )

  // Group platforms by platform type (like in review page)
  const accountMap = new Map<string, typeof socialAccounts[0]>()
  platforms.forEach(platformOrId => {
    const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
    if (accountById) {
      accountMap.set(accountById.id, accountById)
    } else {
      const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
      accountsForPlatform.forEach(account => {
        accountMap.set(account.id, account)
      })
    }
  })
  
  const allAccounts = Array.from(accountMap.values())
  
  // Group accounts by platform
  const accountsByPlatform = new Map<string, typeof socialAccounts[0][]>()
  allAccounts.forEach(account => {
    const platformKey = account.platform.toLowerCase()
    if (!accountsByPlatform.has(platformKey)) {
      accountsByPlatform.set(platformKey, [])
    }
    accountsByPlatform.get(platformKey)!.push(account)
  })
  
  const platformNames = hasPlatformTexts && platformTexts ? Object.keys(platformTexts) : []
  
  // Get default selection
  let defaultSelection: string | null = null
  if (hasPlatformTexts && platformNames.length > 0) {
    const firstAccountWithText = allAccounts.find(account => 
      platformNames.includes(account.platform.toLowerCase())
    )
    defaultSelection = firstAccountWithText?.id || null
  }
  if (!defaultSelection && allAccounts.length > 0) {
    defaultSelection = allAccounts[0].id
  }

  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Show all accounts grouped by platform, each individually selectable - exactly like review page */}
      {allAccounts.length > 0 ? (
        Array.from(accountsByPlatform.entries()).map(([platformKey, accounts]) => {
          const hasTextForPlatform = hasPlatformTexts && platformNames.includes(platformKey)
          
          return (
            <div key={platformKey} className="flex items-center gap-1">
              {accounts.map((account) => {
                const isSelected = selectedPlatformForView === account.id || 
                  (!selectedPlatformForView && account.id === defaultSelection)
                
                return (
                  <div key={account.id} className="relative group">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        // Call onPlatformSelect exactly like review page - always call if provided
                        onPlatformSelect?.(account.id)
                      }}
                      className={cn(
                        "relative transition-all rounded-full p-1 cursor-pointer opacity-100",
                        isSelected && "scale-105"
                      )}
                      title={hasTextForPlatform 
                        ? `View ${account.platform} optimized text for ${account.accountName || account.platform}` 
                        : `View base post text for ${account.accountName || account.platform}`}
                    >
                      <div style={{ pointerEvents: 'none' }}>
                        <ConnectedSocialAccount
                          account={account}
                          size="sm"
                          showConnectedDate={false}
                          hideAccountInfo={true}
                          selectable={false}
                          borderColor={isSelected ? 'border-palette-gold' : undefined}
                        />
                      </div>
                    </button>
                    <button
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        onPlatformRemove(account.id)
                      }}
                      className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity z-10"
                      title="Remove platform"
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })
      ) : null}
      
      {/* Show platform names that don't have accounts */}
      {platformNames.filter(p => !accountsByPlatform.has(p)).map((platformName) => {
        const isSelected = selectedPlatformForView === platformName
        return (
          <button
            key={platformName}
            type="button"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (onPlatformSelect && displayPostId) {
                onPlatformSelect(platformName)
              }
            }}
            className={cn(
              "relative transition-all rounded-lg border-2 px-3 py-1.5 cursor-pointer",
              isSelected 
                ? "ring-2 ring-palette-gold border-palette-gold bg-palette-gold/10 shadow-md" 
                : "border-gray-300 bg-white hover:border-palette-gold/50 hover:bg-gray-50 opacity-70 hover:opacity-100"
            )}
            title={`View ${platformName} optimized text`}
          >
            <span className="text-sm font-medium text-gray-700 capitalize pointer-events-none">
              {platformName}
            </span>
          </button>
        )
      })}
      
      {!showAvailablePlatforms && (
        <button
          onClick={onToggleAvailablePlatforms}
          className="w-12 h-12 rounded-full border-2 border-gray-300 hover:border-palette-gold bg-white hover:bg-gray-50 flex items-center justify-center transition-colors"
          title="Add platform"
        >
          <Plus className="h-5 w-5 text-gray-600" />
        </button>
      )}
      
      {showAvailablePlatforms && (
        <>
          <TooltipProvider>
            {availableAccounts.map((account) => {
              const validation = canSelectPlatform ? canSelectPlatform(account.platform) : { canSelect: true }
              const isDisabled = !validation.canSelect
              
              return (
                <Tooltip key={account.id}>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => {
                        if (isDisabled) {
                          return
                        }
                        onPlatformAdd(account.id)
                        onToggleAvailablePlatforms()
                      }}
                      disabled={isDisabled}
                      className={cn(
                        "relative transition-opacity rounded-full",
                        isDisabled 
                          ? "opacity-30 cursor-not-allowed" 
                          : "opacity-50 hover:opacity-70"
                      )}
                    >
                      <div className="relative">
                        <ConnectedSocialAccount
                          account={account}
                          size="sm"
                          showConnectedDate={false}
                          hideAccountInfo={true}
                          selectable={false}
                        />
                        {isDisabled && (
                          <div className="absolute top-0 left-0 w-4 h-4 bg-red-500 rounded-full flex items-center justify-center border-2 border-white shadow-md z-10">
                            <XCircle className="h-2.5 w-2.5 text-white" strokeWidth={3} fill="currentColor" />
                          </div>
                        )}
                      </div>
                    </button>
                  </TooltipTrigger>
                  {isDisabled && validation.reason && (
                    <TooltipContent className="bg-gray-900 text-white px-4 py-2 max-w-xs">
                      <p>{validation.reason}</p>
                    </TooltipContent>
                  )}
                </Tooltip>
              )
            })}
          </TooltipProvider>
          <button
            onClick={onToggleAvailablePlatforms}
            className="w-12 h-12 rounded-full border-2 border-gray-300 hover:border-palette-gold bg-white hover:bg-gray-50 flex items-center justify-center transition-colors"
            title="Close"
          >
            <XIcon className="h-5 w-5 text-gray-600" />
          </button>
        </>
      )}
    </div>
  )
}

