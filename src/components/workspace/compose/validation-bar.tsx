'use client'

import React from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations'
import { 
  getPlatformSpecs, 
  isMediaRequired, 
  getRequiredMediaTypes,
  detectMediaTypeFromPath 
} from '@/lib/platforms/client'
import { cn } from '@/lib/utils'

interface ValidationBarProps {
  text: string
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  platformTexts?: Record<string, string> // Platform-specific texts (key is platform name lowercase)
  onValidationChange?: (hasErrors: boolean) => void // Callback to report validation status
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
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  platformTexts,
  onValidationChange,
}: ValidationBarProps) {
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
          displayName: 'Unknown Platform',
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
      const textToValidate = platformTexts?.[platformName] ?? text

      // Check if text is empty (required for all platforms)
      const textIsEmpty = !textToValidate || textToValidate.trim().length === 0
      
      // Validate text
      const textValidation = validateTextForPlatform(platformName, textToValidate)
      
      // Override validation if text is empty - all platforms require text
      if (textIsEmpty) {
        textValidation.valid = false
        textValidation.error = 'Post text is required'
      }
      
      // Validate media
      let mediaValid = true
      let mediaError: string | undefined

      if (isMediaRequired(platformName)) {
        const requiredTypes = getRequiredMediaTypes(platformName)
        
        if (requiredTypes.length === 0) {
          // Platform requires some media but we don't know which type
          if (mediaUrls.length === 0) {
            mediaValid = false
            mediaError = `${displayName} requires media to be attached`
          }
        } else {
          // Check specific media type requirements
          const requiresOnlyVideo = requiredTypes.includes('video') && !requiredTypes.includes('image')
          
          if (requiresOnlyVideo) {
            // Platform requires video only (TikTok, YouTube)
            if (!hasVideo) {
              mediaValid = false
              mediaError = `${displayName} requires a video to be attached`
            }
          } else if (requiredTypes.includes('image')) {
            // Platform requires image (Pinterest, Instagram) - can be satisfied by image OR video
            if (!hasImage && !hasVideo) {
              mediaValid = false
              mediaError = `${displayName} requires an image or video to be attached`
            }
          } else {
            // Platform requires some media type we don't recognize
            if (mediaUrls.length === 0) {
              mediaValid = false
              mediaError = `${displayName} requires media to be attached`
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
  }, [selectedPlatforms, socialAccounts, text, mediaUrls, platformTexts, hasImageMedia, hasVideoMedia])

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

  // Don't show validation bar if no platforms are selected
  if (selectedPlatforms.length === 0) {
    return null
  }

  return (
    <div className={cn(
      "border-t border-gray-300 bg-white p-3",
      allValid ? "bg-green-50 border-green-200" : "bg-red-50 border-red-200"
    )}>
      <div className="flex items-center gap-2">
        {allValid ? (
          <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0" />
        ) : (
          <XCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          {allValid ? (
            <span className="text-sm font-medium text-green-800">
              All platforms validated successfully
            </span>
          ) : (
            <div className="space-y-1">
              <span className="text-sm font-medium text-red-800 block">
                Validation errors:
              </span>
              <ul className="text-xs text-red-700 space-y-0.5">
                {errors.map((error, index) => (
                  <li key={index}>• {error}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

