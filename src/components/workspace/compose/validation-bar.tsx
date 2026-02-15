'use client'

import React from 'react'
import { CheckCircle2, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations'
import {
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface ValidationBarProps {
  text?: string // Legacy prop name
  content?: string // New prop name (alias for text)
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  platformTexts?: Record<string, string> // Platform-specific texts (key is platform name lowercase)
  onValidationChange?: (hasErrors: boolean) => void // Callback to report validation status
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void // Callback to report per-platform validation (accountId -> isValid)
  className?: string
  reelsPlatforms?: string[] // Account IDs of platforms selected in reels/shorts section
  // Platform optimization mode props
  isPlatformOptimized?: boolean // When true, use optimizedPlatformTexts keyed by platform name (lowercase)
  optimizedPlatformTexts?: Record<string, string> // Platform-name-keyed texts (e.g., "twitter", "threads") when isPlatformOptimized is true
  // Pinterest board validation
  pinterestBoardIds?: Record<string, string> // accountId -> boardId
}

interface PlatformValidation {
  platformId: string
  platformName: string
  displayName: string
  textValid: boolean
  textError?: string
  textCount: number
  textMax: number
  mediaValid: boolean
  mediaError?: string
  configValid?: boolean
  configError?: string
  overallValid: boolean
}

// Platform icon helper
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

// Stable defaults to avoid infinite re-render loops from useMemo dependency changes
const STABLE_EMPTY_ARRAY: string[] = []
const STABLE_EMPTY_RECORD: Record<string, string> = {}
const STABLE_EMPTY_BOARD_IDS: Record<string, string> = {}

export function ValidationBar({
  text,
  content,
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  platformTexts,
  onValidationChange,
  onPlatformValidationsChange,
  className,
  reelsPlatforms = STABLE_EMPTY_ARRAY,
  isPlatformOptimized = false,
  optimizedPlatformTexts = STABLE_EMPTY_RECORD,
  pinterestBoardIds = STABLE_EMPTY_BOARD_IDS,
}: ValidationBarProps) {
  const t = useTranslations('compose.validation')

  // Use content if provided, otherwise fall back to text
  const textToValidate = content ?? text ?? ''

  // Helper to check if image media is present
  const hasImageMedia = React.useCallback((urls: string[]): boolean => {
    return urls.some(url => {
      if (!url) return false
      try {
        const urlWithoutQuery = url.split('?')[0]
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(url)
        return type === 'image' || hasImageExtension
      } catch {
        return /\.(jpg|jpeg|png|gif|webp|bmp)(\?|$|%|&)/i.test(url)
      }
    })
  }, [])

  // Helper to check if video media is present
  const hasVideoMedia = React.useCallback((urls: string[]): boolean => {
    return urls.some(url => {
      if (!url) return false
      try {
        const urlWithoutQuery = url.split('?')[0]
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
        return type === 'video' || hasVideoExtension
      } catch {
        return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
      }
    })
  }, [])

  // Validate all selected platforms
  const validations = React.useMemo<PlatformValidation[]>(() => {
    if (selectedPlatforms.length === 0) {
      return []
    }

    const hasImage = hasImageMedia(mediaUrls)
    const hasVideo = hasVideoMedia(mediaUrls)

    return selectedPlatforms.map(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      if (!account) {
        return {
          platformId,
          platformName: 'unknown',
          displayName: t('unknownPlatform'),
          textValid: true,
          textCount: 0,
          textMax: 0,
          mediaValid: true,
          overallValid: true,
        }
      }

      const platformName = account.platform.toLowerCase() as Platform
      const specs = getPlatformSpecs(platformName)
      const displayName = specs?.displayName || account.accountName || account.platform

      // Get platform-specific text if available, otherwise use base text
      let platformText: string
      if (isPlatformOptimized && platformName in optimizedPlatformTexts) {
        platformText = optimizedPlatformTexts[platformName]
      } else if (platformTexts && platformName in platformTexts) {
        platformText = platformTexts[platformName]
      } else {
        platformText = textToValidate
      }

      // Check if text is empty (required for all platforms)
      const textIsEmpty = !platformText || platformText.trim().length === 0

      // Validate text
      const textValidation = validateTextForPlatform(platformName, platformText)

      // Override validation if text is empty - all platforms require text
      if (textIsEmpty) {
        textValidation.valid = false
        textValidation.error = t('postTextRequired')
      } else if (!textValidation.valid && textValidation.error) {
        textValidation.error = t('characterLimitExceeded', {
          platform: displayName,
          maxLength: textValidation.maxLength,
          characterCount: textValidation.characterCount
        })
      }

      // Validate media
      let mediaValid = true
      let mediaError: string | undefined

      const isInReelsSection = reelsPlatforms.includes(platformId)

      if (isInReelsSection) {
        if (!hasVideo) {
          mediaValid = false
          mediaError = t('requiresVideo', { platform: displayName })
        }
      } else if (isMediaRequired(platformName)) {
        const requiredTypes = getRequiredMediaTypes(platformName)

        if (requiredTypes.length === 0) {
          if (mediaUrls.length === 0) {
            mediaValid = false
            mediaError = t('requiresMedia', { platform: displayName })
          }
        } else {
          const requiresOnlyVideo = requiredTypes.includes('video') && !requiredTypes.includes('image')

          if (requiresOnlyVideo) {
            if (!hasVideo) {
              mediaValid = false
              mediaError = t('requiresVideo', { platform: displayName })
            }
          } else if (requiredTypes.includes('image')) {
            if (!hasImage && !hasVideo) {
              mediaValid = false
              mediaError = t('requiresImageOrVideo', { platform: displayName })
            }
          } else {
            if (mediaUrls.length === 0) {
              mediaValid = false
              mediaError = t('requiresMedia', { platform: displayName })
            }
          }
        }
      }

      // Validate platform-specific configuration
      let configValid = true
      let configError: string | undefined

      if (platformName === 'pinterest' && !pinterestBoardIds[platformId]) {
        configValid = false
        configError = t('pinterestBoardRequired')
      }

      const overallValid = textValidation.valid && mediaValid && configValid

      return {
        platformId,
        platformName,
        displayName,
        textValid: textValidation.valid,
        textError: textValidation.error,
        textCount: textValidation.characterCount,
        textMax: textValidation.maxLength,
        mediaValid,
        mediaError,
        configValid,
        configError,
        overallValid,
      }
    })
  }, [selectedPlatforms, socialAccounts, textToValidate, mediaUrls, platformTexts, hasImageMedia, hasVideoMedia, reelsPlatforms, t, isPlatformOptimized, optimizedPlatformTexts, pinterestBoardIds])

  const allValid = validations.length > 0 ? validations.every(v => v.overallValid) : true

  // Deduplicate validations by platform name for display purposes
  // Keep the first validation for each platform (they should have the same validation result)
  const uniqueValidations = React.useMemo(() => {
    const seen = new Set<string>()
    return validations.filter(v => {
      if (seen.has(v.platformName)) return false
      seen.add(v.platformName)
      return true
    })
  }, [validations])

  const invalidValidations = uniqueValidations.filter(v => !v.overallValid)
  const errorCount = invalidValidations.length

  // Use refs for callbacks to avoid infinite re-render loops
  // (parent passes inline arrow functions that change identity every render)
  const onValidationChangeRef = React.useRef(onValidationChange)
  onValidationChangeRef.current = onValidationChange
  const onPlatformValidationsChangeRef = React.useRef(onPlatformValidationsChange)
  onPlatformValidationsChangeRef.current = onPlatformValidationsChange

  // Report validation status to parent
  React.useEffect(() => {
    onValidationChangeRef.current?.(!allValid && selectedPlatforms.length > 0)
  }, [allValid, selectedPlatforms.length])

  // Report per-platform validation status to parent
  // Compare with previous values to avoid infinite re-render loops:
  // new object reference → parent setState → parent re-render → new validations → effect → loop
  const prevPlatformValidationsRef = React.useRef<Record<string, boolean>>({})
  React.useEffect(() => {
    if (onPlatformValidationsChangeRef.current) {
      const platformValidationMap: Record<string, boolean> = {}
      validations.forEach(v => {
        platformValidationMap[v.platformId] = v.overallValid
      })
      // Only call setState if values actually changed
      const prev = prevPlatformValidationsRef.current
      const keys = Object.keys(platformValidationMap)
      const prevKeys = Object.keys(prev)
      const changed = keys.length !== prevKeys.length ||
        keys.some(k => prev[k] !== platformValidationMap[k])
      if (changed) {
        prevPlatformValidationsRef.current = platformValidationMap
        onPlatformValidationsChangeRef.current(platformValidationMap)
      }
    }
  }, [validations])

  const [isExpanded, setIsExpanded] = React.useState(false)

  // Don't show validation bar if no platforms are selected
  if (selectedPlatforms.length === 0) {
    return null
  }

  const hasExpandableContent = errorCount > 0

  return (
    <div className={cn(
      "border rounded-xl overflow-hidden transition-all duration-200",
      "bg-gray-50 dark:bg-[#2a2a2a] border-gray-200 dark:border-palette-cream/10",
      className
    )}>
      {/* Main bar */}
      <div
        className={cn(
          "flex items-center gap-3 px-4 py-2.5",
          hasExpandableContent && "cursor-pointer hover:bg-gray-100 dark:hover:bg-[#333]"
        )}
        onClick={() => hasExpandableContent && setIsExpanded(!isExpanded)}
      >
        {/* Platform icons with status indicators */}
        <div className="flex items-center gap-1.5">
          {uniqueValidations.map((validation) => {
            const platformIcon = getPlatformIcon(validation.platformName)
            return (
              <TooltipProvider key={validation.platformName} delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="relative">
                      <div className={cn(
                        "w-7 h-7 rounded-md flex items-center justify-center text-white text-xs font-bold",
                        platformIcon.bgColor
                      )}>
                        {platformIcon.isImage ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={platformIcon.icon}
                            alt={validation.displayName}
                            width={16}
                            height={16}
                            className="object-contain"
                          />
                        ) : (
                          <span className="text-[11px]">{platformIcon.icon}</span>
                        )}
                      </div>
                      {/* Status indicator */}
                      <div className={cn(
                        "absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center border-2 border-gray-50 dark:border-[#2a2a2a]",
                        validation.overallValid
                          ? "bg-green-500"
                          : "bg-amber-500"
                      )}>
                        {validation.overallValid ? (
                          <CheckCircle2 className="w-2.5 h-2.5 text-white" />
                        ) : (
                          <AlertCircle className="w-2.5 h-2.5 text-white" />
                        )}
                      </div>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="bg-gray-900 text-white border-gray-800">
                    <p className="text-xs font-medium">{validation.displayName}</p>
                    {validation.overallValid ? (
                      <p className="text-xs text-green-400">{t('validated')}</p>
                    ) : (
                      <p className="text-xs text-amber-400">
                        {!validation.textValid ? validation.textError : validation.mediaError}
                      </p>
                    )}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )
          })}
        </div>

        {/* Status text */}
        <div className="flex-1 min-w-0">
          {allValid ? (
            <p className="text-sm font-medium text-green-600 dark:text-green-400">
              {t('validated')}
            </p>
          ) : (
            <p className="text-sm font-medium text-amber-600 dark:text-amber-400">
              {errorCount === 1
                ? t('errorsFoundSingular', { count: errorCount })
                : t('errorsFoundPlural', { count: errorCount })
              }
            </p>
          )}
        </div>

        {/* Expand/collapse button */}
        {hasExpandableContent && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setIsExpanded(!isExpanded)
            }}
            className="flex-shrink-0 rounded-md p-1 hover:bg-gray-200 dark:hover:bg-[#444] transition-colors text-gray-500 dark:text-gray-400"
            aria-label={isExpanded ? t('collapseErrors') : t('expandErrors')}
          >
            {isExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Expandable error details */}
      {isExpanded && hasExpandableContent && (
        <div className="px-4 pb-3 pt-0 border-t border-gray-200 dark:border-palette-cream/10">
          <div className="space-y-2 pt-3">
            {invalidValidations.map((validation) => {
              const platformIcon = getPlatformIcon(validation.platformName)
              const errorMessage = !validation.textValid
                ? `${validation.textCount} / ${validation.textMax} characters`
                : validation.mediaError || validation.configError

              return (
                <div key={validation.platformName} className="flex items-center gap-3">
                  {/* Platform icon */}
                  <div className={cn(
                    "w-6 h-6 rounded flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0",
                    platformIcon.bgColor
                  )}>
                    {platformIcon.isImage ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={platformIcon.icon}
                        alt={validation.displayName}
                        width={14}
                        height={14}
                        className="object-contain"
                      />
                    ) : (
                      <span>{platformIcon.icon}</span>
                    )}
                  </div>
                  {/* Error message */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-700 dark:text-gray-300">
                      {!validation.textValid ? (
                        <span>
                          <span className="font-medium text-amber-600 dark:text-amber-400">{validation.textCount}</span>
                          <span className="text-gray-500 dark:text-gray-400"> / {validation.textMax} characters</span>
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">{errorMessage}</span>
                      )}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
