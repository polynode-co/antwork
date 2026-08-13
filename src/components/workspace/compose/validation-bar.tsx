'use client'

import React from 'react'
import { AlertCircle, Image as ImageIcon } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import {
  validateTextForPlatform,
  getDerivedTitleWarning,
  type Platform
} from '@/lib/platforms/common/text-validations'
import {
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface ValidationBarProps {
  text?: string // Legacy prop name
  content?: string // New prop name (alias for text)
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  onValidationChange?: (hasErrors: boolean) => void // Callback to report validation status
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void // Callback to report per-platform validation (accountId -> isValid)
  className?: string
  reelsPlatforms?: string[] // Account IDs of platforms selected in reels/shorts section
  // Pinterest board validation
  pinterestBoardIds?: Record<string, string> // accountId -> boardId
  // TikTok requires an explicit privacy choice per post; see the check below.
  tiktokConfigs?: Record<string, TikTokPostConfig> // accountId -> config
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
  /**
   * Set when the platform will cut a title out of the post body — YouTube only.
   * A notice, not an error: it never blocks publishing and does not affect
   * `overallValid`. It exists because the alternative is the author finding out
   * from YouTube.
   */
  titleNotice?: string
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
const STABLE_EMPTY_TIKTOK_CONFIGS: Record<string, TikTokPostConfig> = {}

export function ValidationBar({
  text,
  content,
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  onValidationChange,
  onPlatformValidationsChange,
  className,
  reelsPlatforms = STABLE_EMPTY_ARRAY,
  pinterestBoardIds = STABLE_EMPTY_BOARD_IDS,
  tiktokConfigs = STABLE_EMPTY_TIKTOK_CONFIGS,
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
          // error-reporting: log-only — an undecodable Storage path is used
          // as-is; the extension test below still runs.
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(url)
        return type === 'image' || hasImageExtension
      } catch {
        // error-reporting: log-only — falls through to the raw-string extension
        // test.
        return /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(url)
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
          // error-reporting: log-only — an undecodable Storage path is used
          // as-is; the extension test below still runs.
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
        return type === 'video' || hasVideoExtension
      } catch {
        // error-reporting: log-only — URL parsing failed, so fall back to
        // testing the raw string for a video extension.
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

      const platformText = textToValidate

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

      // TikTok refuses a post whose privacy_level is not one of the options it
      // returned for this creator, and there is no default we are allowed to
      // pick — so an unanswered picker blocks publishing rather than quietly
      // becoming "public", which is what it used to do.
      if (platformName === 'tiktok' && !tiktokConfigs[platformId]?.privacyLevel) {
        configValid = false
        configError = t('tiktokPrivacyRequired')
      }

      // Branded content cannot be private (TikTok's Branded Content Policy).
      if (
        platformName === 'tiktok' &&
        tiktokConfigs[platformId]?.brandedContent &&
        tiktokConfigs[platformId]?.privacyLevel === 'SELF_ONLY'
      ) {
        configValid = false
        configError = t('tiktokBrandedNotPrivate')
      }

      // Advisory only — deliberately not folded into overallValid.
      const derivedTitle = getDerivedTitleWarning(platformName, platformText)
      const titleNotice = derivedTitle
        ? t('titleTruncated', {
            platform: displayName,
            limit: derivedTitle.limit,
            title: derivedTitle.title
          })
        : undefined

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
        titleNotice,
        overallValid,
      }
    })
  }, [selectedPlatforms, socialAccounts, textToValidate, mediaUrls, hasImageMedia, hasVideoMedia, reelsPlatforms, t, pinterestBoardIds, tiktokConfigs])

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

  // Don't show validation bar if no platforms are selected
  if (selectedPlatforms.length === 0) {
    return null
  }

  const mediaCount = mediaUrls.length

  return (
    <div className={cn(
      "overflow-hidden transition-all duration-200",
      "bg-gray-50 dark:bg-[#0F0F0F] border-t border-gray-200 dark:border-[#222222]",
      className
    )}>
      {/* Compact inline validation */}
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        {/* Per-platform character counts */}
        <div className="flex items-center gap-3">
          {uniqueValidations.map((validation) => {
            const platformIcon = getPlatformIcon(validation.platformName)
            const isOverLimit = validation.textCount > validation.textMax
            // Only show "near limit" warning when over the limit; while still within
            // the allowed range, render as valid (no amber/warning) — being close to
            // but under the limit is not an error.
            const isNearLimit = false
            return (
              <TooltipProvider key={validation.platformName} delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1.5">
                      <div className={cn(
                        "w-[14px] h-[14px] rounded-[3px] flex items-center justify-center text-white flex-shrink-0",
                        platformIcon.bgColor
                      )}>
                        {platformIcon.isImage ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={platformIcon.icon}
                            alt={validation.displayName}
                            width={8}
                            height={8}
                            className="object-contain"
                          />
                        ) : (
                          <span className="text-[6px] font-bold">{platformIcon.icon}</span>
                        )}
                      </div>
                      <span className={cn(
                        "font-jetbrains text-[10px] tabular-nums",
                        isOverLimit ? "text-red-500" :
                        isNearLimit ? "text-amber-500" :
                        validation.overallValid ? "text-emerald-500" : "text-[#333333]"
                      )}>
                        {validation.textCount} / {validation.textMax.toLocaleString()}
                      </span>
                      {isNearLimit && !isOverLimit && (
                        <AlertCircle className="w-[10px] h-[10px] text-amber-500" />
                      )}
                      {isOverLimit && (
                        <AlertCircle className="w-[10px] h-[10px] text-red-500" />
                      )}
                      {validation.titleNotice && !isOverLimit && (
                        <AlertCircle className="w-[10px] h-[10px] text-amber-500" />
                      )}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="bg-gray-900 text-white border-gray-800 max-w-xs">
                    <p className="text-xs font-medium">{validation.displayName}</p>
                    {validation.overallValid ? (
                      <p className="text-xs text-green-400">{t('validated')}</p>
                    ) : (
                      <p className="text-xs text-amber-400">
                        {!validation.textValid ? validation.textError : validation.mediaError}
                      </p>
                    )}
                    {validation.titleNotice && (
                      <p className="text-xs text-amber-400 mt-1">{validation.titleNotice}</p>
                    )}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )
          })}
        </div>

        {/* Media count */}
        <div className="flex items-center gap-1.5">
          <ImageIcon className={cn("w-3 h-3", mediaCount > 0 ? "text-palette-orange" : "text-[#333333]")} />
          <span className={cn("font-jetbrains text-[10px]", mediaCount > 0 ? "text-palette-orange" : "text-[#333333]")}>
            {mediaCount} media
          </span>
        </div>
      </div>
    </div>
  )
}
