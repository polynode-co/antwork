'use client'

import React from 'react'
import { Loader2, Sparkles, X, Plus, Layers } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SocialAccount, UserTag } from '@/types/database'
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MentionAutocomplete } from './mention-autocomplete'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getImageUrl } from '@/lib/image-utils'

const getMentionPlatformIcon = (platform: string): { src: string; invert?: boolean; unoptimized?: boolean } => {
  switch (platform) {
    case 'linkedin': return { src: '/linkedin-logo.svg' }
    case 'x': return { src: '/x-logo.svg', invert: true }
    case 'facebook': return { src: '/facebook-logo.svg' }
    case 'threads': return { src: '/threads-white-icon.webp', unoptimized: true }
    case 'youtube': return { src: '/youtube-logo.svg' }
    case 'instagram': return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok': return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest': return { src: '/pinterest-logo.svg' }
    default: return { src: '' }
  }
}

// Stable defaults to prevent re-render loops from new array/object references
const STABLE_EMPTY_URLS: string[] = []
const STABLE_EMPTY_REELS: string[] = []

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
  optimizingText?: string
  // Draft action props
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  // Validation props
  mediaUrls?: string[]
  onValidationChange?: (hasErrors: boolean) => void
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void
  reelsPlatforms?: string[]
  isPlatformOptimized?: boolean
  optimizedPlatformTexts?: Record<string, string>
  // Content override - when provided, renders this instead of textarea (e.g., TextSuggestionsView)
  contentOverride?: React.ReactNode
  hideActionsBar?: boolean
  // Pinterest board validation
  pinterestBoardIds?: Record<string, string>
  // Mention autocomplete
  onUserTagsChange?: (tags: UserTag[]) => void
  userTags?: UserTag[]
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
      return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' }
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-white' }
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
  optimizingText,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSaveDraft: _onSaveDraft,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isSavingDraft: _isSavingDraft = false,
  // Validation props - now handled at compose-canvas level
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  mediaUrls: _mediaUrls = STABLE_EMPTY_URLS,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onValidationChange: _onValidationChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onPlatformValidationsChange: _onPlatformValidationsChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  reelsPlatforms: _reelsPlatforms = STABLE_EMPTY_REELS,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isPlatformOptimized: _isPlatformOptimized = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  optimizedPlatformTexts: _optimizedPlatformTexts,
  contentOverride,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  hideActionsBar: _hideActionsBar = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  pinterestBoardIds: _pinterestBoardIds,
  onUserTagsChange,
  userTags = [],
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

  // Character count (used by validation bar at compose-canvas level)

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

  // Auto-resize textarea to fit content
  const autoResize = React.useCallback(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${textarea.scrollHeight}px`
    }
  }, [])

  // Auto-focus textarea and auto-resize when switching tabs
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.setSelectionRange(0, 0)
      textarea.focus()
      autoResize()
    }
  }, [activeTab, autoResize])

  // Auto-resize when content changes or when textarea reappears after contentOverride is removed
  const hasContentOverride = !!contentOverride
  React.useEffect(() => {
    autoResize()
  }, [currentText, autoResize, hasContentOverride])

  // Track if validation bar is visible (platforms are selected)
  return (
    <div className="flex flex-col">
      {/* Tab Bar - Underline style tabs */}
      <div className={cn(
        "flex items-center px-3 py-0 border-b",
        "bg-white dark:bg-[#111111]",
        "border-gray-200 dark:border-[#222222]"
      )}>
        {/* Post content tab (single-account model: this is THE post copy) */}
        <button
          type="button"
          onClick={() => onActiveTabChange('base')}
          className={cn(
            "flex items-center gap-1.5 px-3 py-2.5 text-[11px] font-semibold transition-all cursor-pointer border-b-2",
            isBaseTab
              ? "border-palette-orange text-palette-orange"
              : "border-transparent text-gray-500 dark:text-[#555555] hover:text-gray-700 dark:hover:text-[#777777]"
          )}
        >
          <Layers className="h-3.5 w-3.5" />
          {t('baseTab')}
        </button>

        {/* Customized platform tabs */}
        {platformsWithTabs.map((platformKey) => {
          const isActive = activeTab === platformKey
          const platformIcon = getPlatformIcon(platformKey)
          const displayName = getPlatformDisplayName(platformKey)

          return (
            <div key={platformKey} className="relative group flex items-center">
              <button
                type="button"
                onClick={() => onActiveTabChange(platformKey)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-2.5 text-[11px] font-medium transition-all cursor-pointer border-b-2",
                  isActive
                    ? "border-palette-orange text-palette-orange"
                    : "border-transparent text-gray-500 dark:text-[#555555] hover:text-gray-700 dark:hover:text-[#777777]"
                )}
              >
                <div className={cn(
                  "w-[14px] h-[14px] rounded-[3px] flex items-center justify-center text-white flex-shrink-0",
                  platformIcon.bgColor
                )}>
                  {platformIcon.isImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={platformIcon.icon} alt={displayName} width={8} height={8} className="object-contain" />
                  ) : (
                    <span className="text-[6px] font-bold">{platformIcon.icon}</span>
                  )}
                </div>
                {displayName}
              </button>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onRemovePlatformTab(platformKey) }}
                  className="w-4 h-4 -ml-1 mr-0.5 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-all"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )
        })}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Customize button — only show when more than 1 platform selected */}
        {!isReadOnly && addablePlatforms.length > 1 && (
          <Popover open={addPlatformOpen} onOpenChange={setAddPlatformOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="flex items-center gap-1 px-2 py-2.5 text-[11px] transition-all cursor-pointer text-[#333333] hover:text-[#777777]"
              >
                <Plus className="h-3 w-3" />
                <span className="hidden sm:inline">Customize</span>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-52 p-2 bg-[#141414] border-[#222222]" align="end">
              <div className="flex flex-col gap-1">
                <p className="text-xs text-[#555555] px-2 py-1 font-medium">
                  {t('selectPlatformToCustomize')}
                </p>
                {addablePlatforms.map((account) => {
                  const platformIcon = getPlatformIcon(account.platform)
                  const displayName = getPlatformDisplayName(account.platform)
                  return (
                    <button
                      key={account.platform.toLowerCase()}
                      type="button"
                      onClick={() => { onAddPlatformTab(account.platform.toLowerCase()); setAddPlatformOpen(false) }}
                      className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-white/5 transition-colors"
                    >
                      <div className={cn(
                        "w-5 h-5 rounded-md flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0",
                        platformIcon.bgColor
                      )}>
                        {platformIcon.isImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={platformIcon.icon} alt={displayName} width={14} height={14} className="object-contain" />
                        ) : (
                          <span>{platformIcon.icon}</span>
                        )}
                      </div>
                      <span className="text-sm text-white">{displayName}</span>
                    </button>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* Content Container */}
      <div
        className={cn(
          "transition-colors duration-200 relative overflow-visible flex flex-col",
          "bg-white dark:bg-[#141414]"
        )}
        style={{ minHeight: '180px' }}
      >
        {contentOverride ? (
          /* Content override (e.g., TextSuggestionsView) - replaces textarea */
          <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex flex-col">
            {contentOverride}
          </div>
        ) : (
          /* Normal textarea with mention chips bar */
          <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex flex-col">
            {/* Mention chips bar */}
            {userTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pb-2">
                {userTags.map((tag, i) => {
                  const account = socialAccounts.find(a =>
                    (a.accountHandle === tag.username || a.accountName === tag.username) && a.platform === tag.platform
                  )
                  const icon = getMentionPlatformIcon(tag.platform || '')
                  const profileUrl = account?.profileImageUrl
                    ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                    : null
                  const isGCS = account?.profileImageUrl?.includes('storage.googleapis.com') ||
                    account?.profileImageUrl?.includes('firebasestorage.googleapis.com')
                  return (
                    <span
                      key={`${tag.username}-${i}`}
                      className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-[#1a1a1a] border border-[#2a2a2a] text-xs font-medium text-white"
                    >
                      <span className="relative flex-shrink-0">
                        <Avatar className="w-4 h-4 border border-[#2a2a2a]">
                          {profileUrl ? (
                            <AvatarImage
                              src={profileUrl}
                              alt={tag.username}
                              className="object-cover"
                              {...(!isGCS ? { unoptimized: 'true' } : {})}
                            />
                          ) : null}
                          <AvatarFallback className="bg-[#222] text-[#6B7280] text-[7px]">
                            {tag.username.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        {icon.src && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#0A0A0A] border border-[#2a2a2a] flex items-center justify-center">
                            <Image
                              src={icon.src}
                              alt={tag.platform || ''}
                              width={6}
                              height={6}
                              className={cn('object-contain', icon.invert && 'brightness-0 invert')}
                              unoptimized={icon.unoptimized}
                            />
                          </span>
                        )}
                      </span>
                      @{tag.username}
                      <button
                        type="button"
                        onClick={() => onUserTagsChange?.(userTags.filter((_, idx) => idx !== i))}
                        className="ml-0.5 text-[#555] hover:text-white transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={currentText}
              onChange={(e) => handleTextChange(e.target.value)}
              maxLength={maxLength}
              disabled={isOptimizing || isReadOnly}
              className={cn(
                "border-0 bg-transparent whitespace-pre-wrap overflow-hidden pt-0 pl-0 pr-3 pb-4 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md",
                "text-base leading-relaxed tracking-wide font-normal",
                "placeholder:text-gray-400 dark:placeholder:text-[#555555] placeholder:font-normal",
                (isOptimizing || isReadOnly) ? "text-gray-500 dark:text-[#777777]" : "text-palette-dark dark:text-white"
              )}
              placeholder={isBaseTab ? t('basePlaceholder') : t('placeholder')}
              style={{
                resize: 'none',
                minHeight: '140px',
              }}
            />

            {/* Mention Autocomplete — uses connected social accounts */}
            {!isReadOnly && (
              <MentionAutocomplete
                textareaRef={textareaRef}
                socialAccounts={socialAccounts}
                onSelect={(account) => {
                  const textarea = textareaRef.current
                  if (!textarea) return
                  const cursorPos = textarea.selectionStart
                  const text = textarea.value
                  const beforeAt = text.lastIndexOf('@', cursorPos - 1)
                  if (beforeAt === -1) return
                  const handle = account.accountHandle || account.accountName
                  // Add userTag BEFORE text change so the ref is updated when draft saves
                  if (onUserTagsChange && account.platform === 'linkedin') {
                    const isOrg = account.accountType === 'organization'
                    const urn = String(account.accountId).startsWith('urn:li:')
                      ? account.accountId
                      : isOrg
                        ? `urn:li:organization:${account.accountId}`
                        : `urn:li:person:${account.accountId}`
                    const newTag: UserTag = {
                      username: handle,
                      platformId: urn,
                      platform: 'linkedin',
                      type: 'mention',
                    }
                    onUserTagsChange([...userTags, newTag])
                  }
                  const newText = text.slice(0, beforeAt) + '@' + handle + ' ' + text.slice(cursorPos)
                  handleTextChange(newText)
                  // Restore focus and cursor
                  setTimeout(() => {
                    const newCursorPos = beforeAt + 1 + handle.length + 1
                    textarea.focus()
                    textarea.setSelectionRange(newCursorPos, newCursorPos)
                  }, 0)
                }}
              />
            )}

            {/* Loading Overlay */}
            {isOptimizing && (
              <div className="absolute inset-0 bg-white/80 dark:bg-[#141414]/80 backdrop-blur-sm flex items-center justify-center z-10">
                <div className="flex flex-col items-center gap-3">
                  <div className="relative">
                    <Loader2 className="h-8 w-8 animate-spin text-palette-orange" />
                    <Sparkles className="h-4 w-4 absolute -top-1 -right-1 text-palette-orange animate-pulse" />
                  </div>
                  <p className="text-palette-dark dark:text-white text-sm font-medium">{optimizingText || t('optimizing')}</p>
                </div>
              </div>
            )}
          </div>
        )}

      </div>

    </div>
  )
}
