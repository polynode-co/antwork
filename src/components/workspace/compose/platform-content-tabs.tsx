'use client'

import React from 'react'
import { Loader2, Sparkles, X, Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { ConnectedSocialAccount } from '@/components/socials/connected-social-account'
import { SocialAccount } from '@/types/database'
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PostActionsBar } from './post-actions-bar'

interface PlatformContentTabsProps {
  selectedPlatforms: string[]
  socialAccounts: SocialAccount[]
  platformTexts: Record<string, string>
  activePlatformTab: string | null
  baseContent: string
  onPlatformTabChange: (platformId: string) => void
  onPlatformTextChange: (platformId: string, text: string) => void
  isOptimizing: boolean
  isReadOnly?: boolean
  // Draft actions props (same as base post)
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isLoadingDrafts?: boolean
}

export function PlatformContentTabs({
  selectedPlatforms,
  socialAccounts,
  platformTexts,
  activePlatformTab,
  baseContent,
  onPlatformTabChange,
  onPlatformTextChange,
  isOptimizing,
  isReadOnly = false,
  onShowDraftSelection,
  onSaveDraft,
  isSavingDraft = false,
  isLoadingDrafts = false,
}: PlatformContentTabsProps) {
  const t = useTranslations('compose.platformOptimization')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const containerRef = React.useRef<HTMLDivElement>(null)

  // Get selected accounts
  const selectedAccounts = selectedPlatforms
    .map(platformId => socialAccounts.find(acc => acc.id === platformId))
    .filter((acc): acc is SocialAccount => acc !== undefined)

  // Get active account - could be by account ID or platform name
  const activeAccount = activePlatformTab
    ? socialAccounts.find(acc => acc.id === activePlatformTab) ||
      socialAccounts.find(acc => acc.platform.toLowerCase() === activePlatformTab.toLowerCase())
    : selectedAccounts[0]

  // Get platform for active tab
  const activePlatform = activeAccount?.platform.toLowerCase() as Platform | undefined

  // Get character limit for active platform
  const maxLength = activePlatform ? PLATFORM_TEXT_LIMITS[activePlatform] || 3000 : 3000

  // Get current text for active platform
  // platformTexts is keyed by platform name (lowercase) from the database
  const activePlatformKey = activeAccount?.platform.toLowerCase()
  const currentText = activePlatformKey && activePlatformKey in platformTexts
    ? platformTexts[activePlatformKey]
    : baseContent

  // Character count
  const characterCount = currentText.length

  // Check if text exceeds limit
  const isOverLimit = characterCount > maxLength

  // Check if platform has custom text (different from base)
  // platformTexts is keyed by platform name (lowercase)
  const hasCustomText = (accountId: string) => {
    const account = socialAccounts.find(acc => acc.id === accountId)
    const platformKey = account?.platform.toLowerCase()
    const text = platformKey ? platformTexts[platformKey] : undefined
    return text !== undefined && text !== baseContent
  }

  // Track cursor position for emoji insertion
  const [cursorPosition, setCursorPosition] = React.useState<number>(0)

  // Handle emoji insertion
  const handleEmojiSelect = (emoji: string) => {
    if (isOptimizing || isReadOnly) return
    // Use platform name (lowercase) as key since platformTexts is keyed by platform name
    const platformKey = activeAccount?.platform.toLowerCase() || selectedAccounts[0]?.platform.toLowerCase()
    if (!platformKey) return

    const position = cursorPosition
    const beforeCursor = currentText.substring(0, position)
    const afterCursor = currentText.substring(position)
    const newContent = `${beforeCursor}${emoji}${afterCursor}`

    if (newContent.length <= maxLength) {
      onPlatformTextChange(platformKey, newContent)
      // Update cursor position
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

  // Auto-focus textarea and reset scroll when switching tabs or posts
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      // Move cursor to start and reset scroll after browser paint
      // so the browser's focus scroll behavior doesn't override it
      textarea.setSelectionRange(0, 0)
      textarea.focus()
      requestAnimationFrame(() => {
        textarea.scrollTop = 0
      })
    }
  }, [activePlatformTab, baseContent])

  if (selectedAccounts.length === 0) {
    return null
  }

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
      {/* Platform Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        <TooltipProvider delayDuration={300}>
          {selectedAccounts.map((account) => {
            // Check if this account's tab is active - could match by ID or platform name
            const isActive = activePlatformTab === account.id ||
              activePlatformTab?.toLowerCase() === account.platform.toLowerCase() ||
              (!activePlatformTab && selectedAccounts[0]?.id === account.id)
            const hasCustom = hasCustomText(account.id)
            const platform = account.platform.toLowerCase() as Platform
            const limit = PLATFORM_TEXT_LIMITS[platform] || 3000
            // Use platform name (lowercase) for lookup since platformTexts is keyed by platform name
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
                    {/* Status indicator - overlays built-in checkmark */}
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

      {/* Textarea for selected platform */}
      <div
        ref={containerRef}
        className={cn(
          "rounded-lg border shadow-sm transition-colors duration-200 relative overflow-visible flex flex-col",
          isOverLimit
            ? "border-red-500/50 bg-red-50 dark:bg-red-900/10"
            : "border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a] hover:border-palette-orange/40"
        )}
        style={{ minHeight: '200px', flex: 1 }}
      >
        <div className="pt-4 pl-4 pb-4 pr-0.5 relative flex-1 min-h-0 flex flex-col">
          <textarea
            ref={textareaRef}
            value={currentText}
            onChange={(e) => {
              // Use platform name (lowercase) as key since platformTexts is keyed by platform name
              const platformKey = activeAccount?.platform.toLowerCase() || selectedAccounts[0]?.platform.toLowerCase()
              if (platformKey) {
                onPlatformTextChange(platformKey, e.target.value)
              }
            }}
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
            placeholder={t('placeholder')}
            style={{
              resize: 'none',
              height: '100%'
            }}
          />

          {/* Loading Overlay */}
          {isOptimizing && (
            <div className="absolute inset-0 bg-gray-200/80 dark:bg-[#3a3a3a]/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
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

        {/* Actions Bar - same as base post */}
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
