'use client'

import React from 'react'
import { CheckCircle2, XCircle, ChevronDown, ChevronUp, Info } from 'lucide-react'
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
  overallValid: boolean
}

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
  reelsPlatforms = [],
  isPlatformOptimized = false,
  optimizedPlatformTexts = {},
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
      // When isPlatformOptimized is true, check optimizedPlatformTexts first
      // optimizedPlatformTexts is keyed by platform NAME (e.g., "twitter", "threads"), NOT account ID
      // Use 'in' operator to check key existence (allows empty strings)
      let platformText: string
      if (isPlatformOptimized && platformName in optimizedPlatformTexts) {
        // Platform optimization is ON - use optimizedPlatformTexts keyed by platform name
        platformText = optimizedPlatformTexts[platformName]
      } else if (platformTexts && platformName in platformTexts) {
        // Fallback to platformTexts from database (also keyed by platform name)
        platformText = platformTexts[platformName]
      } else {
        // Final fallback to base text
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
        // Translate character limit errors
        textValidation.error = t('characterLimitExceeded', {
          platform: displayName,
          maxLength: textValidation.maxLength,
          characterCount: textValidation.characterCount
        })
      }
      
      // Validate media
      let mediaValid = true
      let mediaError: string | undefined

      // Check if this platform is in the reels/shorts section
      const isInReelsSection = reelsPlatforms.includes(platformId)

      // If platform is in reels/shorts section, it MUST have a video attached
      if (isInReelsSection) {
        if (!hasVideo) {
          mediaValid = false
          mediaError = t('requiresVideo', { platform: displayName })
        }
      } else if (isMediaRequired(platformName)) {
        // Standard media validation for non-reels platforms
        const requiredTypes = getRequiredMediaTypes(platformName)
        
        if (requiredTypes.length === 0) {
          // Platform requires some media but we don't know which type
          if (mediaUrls.length === 0) {
            mediaValid = false
            mediaError = t('requiresMedia', { platform: displayName })
          }
        } else {
          // Check specific media type requirements
          const requiresOnlyVideo = requiredTypes.includes('video') && !requiredTypes.includes('image')
          
          if (requiresOnlyVideo) {
            // Platform requires video only (TikTok, YouTube)
            if (!hasVideo) {
              mediaValid = false
              mediaError = t('requiresVideo', { platform: displayName })
            }
          } else if (requiredTypes.includes('image')) {
            // Platform requires image (Pinterest, Instagram) - can be satisfied by image OR video
            if (!hasImage && !hasVideo) {
              mediaValid = false
              mediaError = t('requiresImageOrVideo', { platform: displayName })
            }
          } else {
            // Platform requires some media type we don't recognize
            if (mediaUrls.length === 0) {
              mediaValid = false
              mediaError = t('requiresMedia', { platform: displayName })
            }
          }
        }
      }

      const overallValid = textValidation.valid && mediaValid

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
        overallValid,
      }
    })
  }, [selectedPlatforms, socialAccounts, textToValidate, mediaUrls, platformTexts, hasImageMedia, hasVideoMedia, reelsPlatforms, t, isPlatformOptimized, optimizedPlatformTexts])

  const allValid = validations.length > 0 ? validations.every(v => v.overallValid) : true
  
  // Collect all errors
  const errors: string[] = []
  validations.forEach(validation => {
    if (!validation.textValid && validation.textError) {
      errors.push(`${validation.displayName}: ${validation.textError}`)
    }
    if (!validation.mediaValid && validation.mediaError) {
      errors.push(`${validation.displayName}: ${validation.mediaError}`)
    }
  })

  // Report validation status to parent (must be called before any early returns)
  React.useEffect(() => {
    if (onValidationChange) {
      onValidationChange(!allValid && selectedPlatforms.length > 0)
    }
  }, [allValid, selectedPlatforms.length, onValidationChange])

  // Report per-platform validation status to parent
  React.useEffect(() => {
    if (onPlatformValidationsChange) {
      const platformValidationMap: Record<string, boolean> = {}
      validations.forEach(v => {
        platformValidationMap[v.platformId] = v.overallValid
      })
      onPlatformValidationsChange(platformValidationMap)
    }
  }, [validations, onPlatformValidationsChange])

  // Hook must be called unconditionally before any early returns
  const [isExpanded, setIsExpanded] = React.useState(false)

  // Don't show validation bar if no platforms are selected
  if (selectedPlatforms.length === 0) {
    return null
  }
  
  // Determine bar color based on validation status
  let barColor = 'bg-green-50/50 dark:bg-green-950/30 border-green-200/60 dark:border-green-800/40'
  let iconColor = 'text-green-600 dark:text-green-400'
  let textColor = 'text-green-800 dark:text-green-300'
  let Icon = CheckCircle2
  
  if (!allValid) {
    barColor = 'bg-red-50/70 dark:bg-red-950/30 border-red-200/60 dark:border-red-800/40'
    iconColor = 'text-red-600 dark:text-red-400'
    textColor = 'text-red-800 dark:text-red-300'
    Icon = XCircle
  }
  
  const hasExpandableContent = !allValid && errors.length > 1
  const hasSingleError = !allValid && errors.length === 1

  return (
    <div className={cn(
      "border rounded-xl overflow-hidden shadow-sm backdrop-blur-sm transition-all duration-200",
      barColor,
      className
    )}>
      {/* Always visible single line - fixed height */}
      <div 
        className={cn(
          "flex items-center gap-3 px-4 py-2.5 h-[42px] box-border",
          hasExpandableContent && "cursor-pointer hover:bg-white/30 dark:hover:bg-palette-dark/30"
        )}
        onClick={() => hasExpandableContent && setIsExpanded(!isExpanded)}
      >
        <div className={cn(
          "rounded-full p-1 flex-shrink-0",
          allValid ? "bg-green-100/80 dark:bg-green-900/40" : "bg-red-100/80 dark:bg-red-900/40"
        )}>
          <Icon className={cn("h-4 w-4", iconColor)} />
        </div>
        <div className="flex-1 min-w-0">
          {allValid ? (
            <p className={cn("text-sm font-semibold", textColor)}>{t('validated')}</p>
          ) : hasSingleError ? (
            <div className="flex items-center gap-2">
              <p className={cn("text-sm font-medium truncate flex-1", textColor)} title={errors[0]}>
                {errors[0]}
              </p>
              {(() => {
                const validation = validations.find(v => !v.overallValid)
                if (!validation) return null
                const errorType = !validation.textValid ? 'characterLimit' : 
                                 !validation.mediaValid && validation.mediaError?.includes('video') ? 'requiresVideo' :
                                 !validation.mediaValid && validation.mediaError?.includes('image') ? 'requiresImageOrVideo' :
                                 'requiresMedia'
                return (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help flex-shrink-0" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                        <p className="text-sm text-gray-700 dark:text-palette-cream">
                          {errorType === 'characterLimit' ? 
                            t('tooltips.characterLimit', { platform: validation.displayName, maxLength: validation.textMax, characterCount: validation.textCount }) :
                           errorType === 'requiresVideo' ?
                            t('tooltips.requiresVideo', { platform: validation.displayName }) :
                           errorType === 'requiresImageOrVideo' ?
                            t('tooltips.requiresImageOrVideo', { platform: validation.displayName }) :
                            t('tooltips.requiresMedia', { platform: validation.displayName })}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )
              })()}
            </div>
          ) : (
            <p className={cn("text-sm font-medium", textColor)}>
              {errors.length === 1 
                ? t('errorsFoundSingular', { count: errors.length })
                : t('errorsFoundPlural', { count: errors.length })
              }
            </p>
          )}
        </div>
        {hasExpandableContent && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setIsExpanded(!isExpanded)
            }}
            className={cn(
              "flex-shrink-0 rounded-md p-1 hover:bg-white/40 dark:hover:bg-palette-dark/30 transition-colors",
              iconColor
            )}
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
      
      {/* Expandable details - show when multiple errors */}
      {isExpanded && hasExpandableContent && (
        <div className="px-4 pb-3 pt-0 border-t border-current/10 dark:border-current/20 bg-white/20 dark:bg-palette-dark/30">
          <div className="space-y-2 pt-3">
            {errors.map((error, index) => {
              const errorParts = error.split(': ')
              const platformName = errorParts[0]
              const validation = validations.find(v => v.displayName === platformName && !v.overallValid)
              const errorType = validation && !validation.textValid ? 'characterLimit' : 
                               validation && !validation.mediaValid && validation.mediaError?.includes('video') ? 'requiresVideo' :
                               validation && !validation.mediaValid && validation.mediaError?.includes('image') ? 'requiresImageOrVideo' :
                               validation && !validation.mediaValid ? 'requiresMedia' : null
              
              return (
                <div key={index} className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-current mt-1.5 flex-shrink-0" />
                  <div className="flex-1 flex items-center gap-2">
                    <p className={cn("text-sm font-medium", textColor)}>
                      {error}
                    </p>
                    {validation && errorType && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help flex-shrink-0 mt-0.5" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                            <p className="text-sm text-gray-700 dark:text-palette-cream">
                              {errorType === 'characterLimit' ? 
                                t('tooltips.characterLimit', { platform: validation.displayName, maxLength: validation.textMax, characterCount: validation.textCount }) :
                               errorType === 'requiresVideo' ?
                                t('tooltips.requiresVideo', { platform: validation.displayName }) :
                               errorType === 'requiresImageOrVideo' ?
                                t('tooltips.requiresImageOrVideo', { platform: validation.displayName }) :
                                t('tooltips.requiresMedia', { platform: validation.displayName })}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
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

