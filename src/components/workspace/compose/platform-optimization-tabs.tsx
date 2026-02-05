'use client'

import React from 'react'
import Image from 'next/image'
import { Loader2, Sparkles, X, Plus, Globe } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SocialAccount } from '@/types/database'
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PostActionsBar } from './post-actions-bar'

interface PlatformOptimizationTabsProps {
  baseContent: string
  onBaseContentChange: (text: string) => void
  platformTexts: Record<string, string>
  onPlatformTextsChange: (texts: Record<string, string>) => void
  activeTab: string  // 'base' or platform name (lowercase)
  onActiveTabChange: (tab: string) => void
  onAddPlatformTab: (platformKey: string) => void
  onRemovePlatformTab: (platformKey: string) => void
  selectedPlatforms: string[]  // account IDs
  socialAccounts: SocialAccount[]
  isReadOnly?: boolean
  isOptimizing?: boolean
  // Draft action props
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isLoadingDrafts?: boolean
}

// Platform icon/logo helper - returns platform-specific icon info
const getPlatformIcon = (platform: string): { icon: string; isImage: boolean; bgColor: string } => {
  switch (platform.toLowerCase()) {
    case 'linkedin':
      return { icon: 'in', isImage: false, bgColor: 'bg-[#0A66C2]' }
    case 'x':
      return { icon: '𝕏', isImage: false, bgColor: 'bg-black' }
    case 'facebook':
      return { icon: 'f', isImage: false, bgColor: 'bg-[#1877F2]' }
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true, bgColor: 'bg-black' }
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-[#FF0000]' }
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' }
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-black' }
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-[#E60023]' }
    default:
      return { icon: '?', isImage: false, bgColor: 'bg-gray-500' }
  }
}

// Platform display name helper
const getPlatformDisplayName = (platform: string): string => {
  switch (platform.toLowerCase()) {
    case 'linkedin':
      return 'LinkedIn'
    case 'x':
      return 'X'
    case 'facebook':
      return 'Facebook'
    case 'threads':
      return 'Threads'
    case 'youtube':
      return 'YouTube'
    case 'instagram':
      return 'Instagram'
    case 'tiktok':
      return 'TikTok'
    case 'pinterest':
      return 'Pinterest'
    default:
      return platform
  }
}

export function PlatformOptimizationTabs({
  baseContent,
  onBaseContentChange,
  platformTexts,
  onPlatformTextsChange,
  activeTab,
  onActiveTabChange,
  onAddPlatformTab,
  onRemovePlatformTab,
  selectedPlatforms,
  socialAccounts,
  isReadOnly = false,
  isOptimizing = false,
  onShowDraftSelection,
  onSaveDraft,
  isSavingDraft = false,
  isLoadingDrafts = false,
}: PlatformOptimizationTabsProps) {
  const t = useTranslations('compose.platformOptimization')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const [addPlatformOpen, setAddPlatformOpen] = React.useState(false)

  // Get selected accounts
  const selectedAccounts = selectedPlatforms
    .map(platformId => socialAccounts.find(acc => acc.id === platformId))
    .filter((acc): acc is SocialAccount => acc !== undefined)

  // Get unique platforms from selected accounts (deduplicated by platform name)
  const uniqueSelectedPlatforms = React.useMemo(() => {
    const seen = new Set<string>()
    return selectedAccounts.filter(acc => {
      const key = acc.platform.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [selectedAccounts])

  // Get unique platforms that have custom tabs (keys in platformTexts)
  const platformsWithTabs = Object.keys(platformTexts)

  // Get platforms that can be added (selected but not yet have custom tabs)
  const addablePlatforms = React.useMemo(() => {
    const added = new Set(platformsWithTabs.map(p => p.toLowerCase()))
    return uniqueSelectedPlatforms.filter(acc => !added.has(acc.platform.toLowerCase()))
  }, [uniqueSelectedPlatforms, platformsWithTabs])

  // Check if we're on the base tab
  const isBaseTab = activeTab === 'base'

  // Determine if Base tab should be shown
  // Hide it when all selected platforms have custom tabs
  const showBaseTab = addablePlatforms.length > 0 || platformsWithTabs.length === 0

  // Auto-switch away from base tab if it's hidden
  React.useEffect(() => {
    if (!showBaseTab && isBaseTab && platformsWithTabs.length > 0) {
      onActiveTabChange(platformsWithTabs[0])
    }
  }, [showBaseTab, isBaseTab, platformsWithTabs, onActiveTabChange])

  // Get current text content based on active tab
  const currentText = isBaseTab
    ? baseContent
    : (platformTexts[activeTab] ?? baseContent)

  // Get character limit for active platform
  // For base tab: use the most restrictive limit among platforms that use base content
  const baseTabLimitInfo = React.useMemo(() => {
    if (addablePlatforms.length === 0) {
      return { limit: 3000, platform: null }
    }
    let minLimit = 3000
    let limitingPlatform: string | null = null
    for (const account of addablePlatforms) {
      const platformKey = account.platform.toLowerCase() as Platform
      const platformLimit = PLATFORM_TEXT_LIMITS[platformKey] || 3000
      if (platformLimit < minLimit) {
        minLimit = platformLimit
        limitingPlatform = account.platform
      }
    }
    return { limit: minLimit, platform: limitingPlatform }
  }, [addablePlatforms])

  const activePlatform = isBaseTab ? null : activeTab as Platform
  const maxLength = isBaseTab
    ? baseTabLimitInfo.limit
    : (PLATFORM_TEXT_LIMITS[activePlatform!] || 3000)

  // Character count
  const characterCount = currentText.length
  const isOverLimit = characterCount > maxLength

  // Track cursor position for emoji insertion
  const [cursorPosition, setCursorPosition] = React.useState<number>(0)

  // Handle text change
  const handleTextChange = (newText: string) => {
    if (isBaseTab) {
      onBaseContentChange(newText)
    } else {
      onPlatformTextsChange({
        ...platformTexts,
        [activeTab]: newText
      })
    }
  }

  // Handle emoji insertion
  const handleEmojiSelect = (emoji: string) => {
    if (isOptimizing || isReadOnly) return

    const position = cursorPosition
    const beforeCursor = currentText.substring(0, position)
    const afterCursor = currentText.substring(position)
    const newContent = `${beforeCursor}${emoji}${afterCursor}`

    if (newContent.length <= maxLength) {
      handleTextChange(newContent)
      setTimeout(() => {
        if (textareaRef.current) {
          const newPos = position + emoji.length
          textareaRef.current.setSelectionRange(newPos, newPos)
          textareaRef.current.focus()
          setCursorPosition(newPos)
        }
      }, 0)
    }
  }

  // Track cursor position
  const handleSelectionChange = () => {
    if (textareaRef.current) {
      setCursorPosition(textareaRef.current.selectionStart)
    }
  }

  // Auto-focus textarea and reset scroll when switching tabs
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.setSelectionRange(0, 0)
      textarea.focus()
      requestAnimationFrame(() => {
        textarea.scrollTop = 0
      })
    }
  }, [activeTab])

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Tab Bar - Above the text box but visually connected */}
      <div className={cn(
        "flex items-center gap-1.5 px-3 py-2 rounded-t-lg border border-b-0",
        "bg-gray-50 dark:bg-[#2a2a2a]",
        isOverLimit
          ? "border-red-500/50"
          : "border-gray-300 dark:border-palette-cream/10"
      )}>
        <TooltipProvider delayDuration={300}>
          {/* Base Tab - Only visible when some platforms use base content */}
          {showBaseTab && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onActiveTabChange('base')}
                className={cn(
                  "relative flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-all cursor-pointer",
                  isBaseTab
                    ? "bg-palette-orange text-white shadow-sm"
                    : "bg-white dark:bg-gray-700 text-palette-dark dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-gray-600 border border-gray-200 dark:border-gray-600"
                )}
              >
                {/* Platform icons that use base content - replaces Globe icon */}
                {addablePlatforms.length > 0 ? (
                  <div className="flex items-center -space-x-1.5">
                    {addablePlatforms.slice(0, 3).map((account) => {
                      const platformIcon = getPlatformIcon(account.platform)
                      const displayName = getPlatformDisplayName(account.platform)
                      return (
                        <div
                          key={account.platform.toLowerCase()}
                          className={cn(
                            "w-5 h-5 rounded flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0 ring-1",
                            platformIcon.bgColor,
                            isBaseTab ? "ring-palette-orange" : "ring-white dark:ring-gray-700"
                          )}
                        >
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={displayName}
                              width={14}
                              height={14}
                              className="object-contain"
                            />
                          ) : (
                            <span>{platformIcon.icon}</span>
                          )}
                        </div>
                      )
                    })}
                    {addablePlatforms.length > 3 && (
                      <div className={cn(
                        "w-5 h-5 rounded flex items-center justify-center text-[9px] font-medium bg-gray-500 text-white flex-shrink-0 ring-1",
                        isBaseTab ? "ring-palette-orange" : "ring-white dark:ring-gray-700"
                      )}>
                        +{addablePlatforms.length - 3}
                      </div>
                    )}
                  </div>
                ) : (
                  <Globe className="h-5 w-5 flex-shrink-0" />
                )}
                {t('baseTab')}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="bg-gray-900 text-white border-gray-800">
              <div className="text-xs">
                <p>
                  {addablePlatforms.length > 0
                    ? `${t('baseTabTooltip')} (${addablePlatforms.map(a => getPlatformDisplayName(a.platform)).join(', ')})`
                    : t('baseTabTooltip')
                  }
                </p>
                {baseTabLimitInfo.platform && (
                  <p className="text-gray-400 mt-1">
                    {baseTabLimitInfo.limit} char limit ({getPlatformDisplayName(baseTabLimitInfo.platform)})
                  </p>
                )}
              </div>
            </TooltipContent>
          </Tooltip>
          )}

          {/* Platform Tabs - Show platform logos */}
          {platformsWithTabs.map((platformKey) => {
            const isActive = activeTab === platformKey
            const platform = platformKey as Platform
            const limit = PLATFORM_TEXT_LIMITS[platform] || 3000
            const text = platformTexts[platformKey] || baseContent
            const isOver = text.length > limit
            const isEmpty = !text || text.trim().length === 0
            const hasError = isOver || isEmpty
            const isValid = !hasError
            const platformIcon = getPlatformIcon(platformKey)
            const displayName = getPlatformDisplayName(platformKey)

            return (
              <Tooltip key={platformKey}>
                <TooltipTrigger asChild>
                  <div className="relative group">
                    <button
                      type="button"
                      onClick={() => onActiveTabChange(platformKey)}
                      className={cn(
                        "relative flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-all cursor-pointer",
                        isActive
                          ? hasError
                            ? "bg-white dark:bg-gray-600 shadow-sm ring-2 ring-red-500"
                            : "bg-white dark:bg-gray-600 shadow-sm ring-2 ring-palette-orange"
                          : hasError
                            ? "bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 border border-red-400 dark:border-red-500"
                            : "bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 border border-gray-200 dark:border-gray-600"
                      )}
                    >
                      {/* Platform Icon */}
                      <div className={cn(
                        "w-5 h-5 rounded flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0",
                        platformIcon.bgColor
                      )}>
                        {platformIcon.isImage ? (
                          <Image
                            src={platformIcon.icon}
                            alt={displayName}
                            width={14}
                            height={14}
                            className="object-contain"
                          />
                        ) : (
                          <span>{platformIcon.icon}</span>
                        )}
                      </div>
                      <span className={cn(
                        "hidden sm:inline",
                        isActive ? "text-palette-dark dark:text-palette-cream" : "text-palette-dark/70 dark:text-palette-cream/70"
                      )}>
                        {displayName}
                      </span>
                      {/* Validation indicator - small dot after the name */}
                      <div className={cn(
                        "w-2 h-2 rounded-full flex-shrink-0",
                        isValid ? "bg-green-500" : "bg-red-500"
                      )} />
                    </button>
                    {/* Remove button - hidden when read-only */}
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onRemovePlatformTab(platformKey)
                        }}
                        className={cn(
                          "absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-400 hover:bg-red-500 flex items-center justify-center z-30 transition-all shadow-sm",
                          "opacity-0 group-hover:opacity-100"
                        )}
                      >
                        <X className="h-2.5 w-2.5 text-white" />
                      </button>
                    )}
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-gray-900 text-white border-gray-800">
                  <p className="text-xs">
                    {displayName}
                    {isEmpty && ` - ${t('textRequired')}`}
                    {isOver && ` - ${t('overLimit')}`}
                  </p>
                </TooltipContent>
              </Tooltip>
            )
          })}

          {/* Add Platform Button - hidden when read-only */}
          {!isReadOnly && addablePlatforms.length > 0 && (
            <Popover open={addPlatformOpen} onOpenChange={setAddPlatformOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-all cursor-pointer",
                    "bg-transparent text-palette-dark/50 dark:text-palette-cream/50 hover:text-palette-dark dark:hover:text-palette-cream",
                    "border border-dashed border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500"
                  )}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('addPlatform')}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-52 p-2" align="start">
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-palette-dark/60 dark:text-palette-cream/60 px-2 py-1 font-medium">
                    {t('selectPlatformToCustomize')}
                  </p>
                  {addablePlatforms.map((account) => {
                    const platformIcon = getPlatformIcon(account.platform)
                    const displayName = getPlatformDisplayName(account.platform)
                    return (
                      <button
                        key={account.platform.toLowerCase()}
                        type="button"
                        onClick={() => {
                          onAddPlatformTab(account.platform.toLowerCase())
                          setAddPlatformOpen(false)
                        }}
                        className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                      >
                        <div className={cn(
                          "w-6 h-6 rounded flex items-center justify-center text-white text-xs font-bold flex-shrink-0",
                          platformIcon.bgColor
                        )}>
                          {platformIcon.isImage ? (
                            <Image
                              src={platformIcon.icon}
                              alt={displayName}
                              width={16}
                              height={16}
                              className="object-contain"
                            />
                          ) : (
                            <span>{platformIcon.icon}</span>
                          )}
                        </div>
                        <span className="text-sm text-palette-dark dark:text-palette-cream">
                          {displayName}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </TooltipProvider>
      </div>

      {/* Textarea Container - Connected to tabs above */}
      <div
        className={cn(
          "rounded-b-lg border shadow-sm transition-colors duration-200 relative overflow-visible flex flex-col flex-1 min-h-0",
          isOverLimit
            ? "border-red-500/50 bg-red-50 dark:bg-red-900/10"
            : "border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a] hover:border-palette-orange/40"
        )}
        style={{ minHeight: '180px' }}
      >
        <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex-1 min-h-0 flex flex-col">
          <textarea
            ref={textareaRef}
            value={currentText}
            onChange={(e) => handleTextChange(e.target.value)}
            onSelect={handleSelectionChange}
            onClick={handleSelectionChange}
            onKeyUp={handleSelectionChange}
            disabled={isOptimizing || isReadOnly}
            className={cn(
              "post-textarea-scrollbar border-0 bg-transparent whitespace-pre-wrap overflow-y-auto pt-0 pl-0 pr-3 pb-4 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md flex-1",
              "text-base leading-relaxed tracking-wide font-normal",
              "placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 placeholder:font-normal placeholder:text-sm",
              (isOptimizing || isReadOnly) ? "text-gray-500 dark:text-palette-cream/70" : "text-palette-dark dark:text-palette-cream"
            )}
            placeholder={isBaseTab ? t('basePlaceholder') : t('placeholder')}
            style={{
              resize: 'none',
              height: '100%'
            }}
          />

          {/* Loading Overlay */}
          {isOptimizing && (
            <div className="absolute inset-0 bg-gray-200/80 dark:bg-[#3a3a3a]/80 backdrop-blur-sm rounded-b-lg flex items-center justify-center z-10">
              <div className="flex flex-col items-center gap-3">
                <div className="relative">
                  <Loader2 className="h-8 w-8 animate-spin text-palette-orange" />
                  <Sparkles className="h-4 w-4 absolute -top-1 -right-1 text-palette-orange animate-pulse" />
                </div>
                <p className="text-palette-dark dark:text-palette-cream text-sm font-medium">{t('optimizing')}</p>
              </div>
            </div>
          )}
        </div>

        {/* Actions Bar */}
        <PostActionsBar
          onShowDraftSelection={onShowDraftSelection}
          onSaveDraft={onSaveDraft}
          isSavingDraft={isSavingDraft}
          isLoadingDrafts={isLoadingDrafts}
          isGenerating={isOptimizing || isReadOnly}
          characterCount={characterCount}
          maxLength={maxLength}
          onEmojiSelect={handleEmojiSelect}
        />
      </div>
    </div>
  )
}
