'use client'

import React from 'react'
import { AlertCircle, CheckCircle, Info, ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SocialAccount } from '@/types/database'
import { 
  validateTextForPlatform, 
  Platform 
} from '@/lib/platforms/common/text-validations'
import { 
  getPlatformSpecs, 
  getRequiredMediaTypes,
  detectMediaTypeFromPath,
  MediaType
} from '@/lib/platforms/common/media-specs'

interface ContentValidationBarProps {
  content: string
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  className?: string
  onValidationChange?: (isValid: boolean) => void
}

interface ValidationIssue {
  platform: string
  platformDisplayName: string
  type: 'error' | 'warning' | 'info'
  message: string
}

export function ContentValidationBar({
  content,
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  className,
  onValidationChange
}: ContentValidationBarProps) {
  const validationIssues = React.useMemo(() => {
    const issues: ValidationIssue[] = []
    
    // Get unique platforms from selected account IDs
    const platformsMap = new Map<string, SocialAccount>()
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      if (account && !platformsMap.has(account.platform)) {
        platformsMap.set(account.platform, account)
      }
    })
    
    const platforms = Array.from(platformsMap.values())
    
    // No platforms selected - show info
    if (platforms.length === 0) {
      issues.push({
        platform: 'general',
        platformDisplayName: 'General',
        type: 'info',
        message: 'Select target platforms to see content requirements'
      })
      return issues
    }
    
    // Validate each platform
    platforms.forEach(account => {
      const platform = account.platform.toLowerCase() as Platform
      const platformDisplayName = getPlatformSpecs(platform)?.displayName || account.platform
      
      // Text validation
      const textValidation = validateTextForPlatform(platform, content)
      
      if (!textValidation.valid) {
        const overflow = textValidation.characterCount - textValidation.maxLength
        issues.push({
          platform,
          platformDisplayName,
          type: 'error',
          message: `${platformDisplayName}: Text is ${overflow} character${overflow > 1 ? 's' : ''} over the ${textValidation.maxLength} limit`
        })
      } else if (textValidation.characterCount === 0 && mediaUrls.length === 0) {
        // Only warn about empty content if there's no media either
        issues.push({
          platform,
          platformDisplayName,
          type: 'warning',
          message: `${platformDisplayName}: Add some text or media to post`
        })
      }
      
      // Media validation
      const requiredMediaTypes = getRequiredMediaTypes(platform)
      
      if (requiredMediaTypes.length > 0) {
        // Detect what media types are currently attached
        const attachedMediaTypes = new Set<MediaType>()
        mediaUrls.forEach(url => {
          // Extract path before query parameters for Firebase Storage URLs
          const urlWithoutQuery = url.split('?')[0]
          
          // Decode URL-encoded path to properly detect file extensions
          let decodedUrl = urlWithoutQuery
          try {
            decodedUrl = decodeURIComponent(urlWithoutQuery)
          } catch {
            // If decoding fails, use original URL
            decodedUrl = urlWithoutQuery
          }
          
          const mediaType = detectMediaTypeFromPath(decodedUrl)
          if (mediaType) {
            attachedMediaTypes.add(mediaType)
          }
        })
        
        // Check if required media types are satisfied
        const hasRequiredMedia = requiredMediaTypes.some(requiredType => 
          attachedMediaTypes.has(requiredType)
        )
        
        if (!hasRequiredMedia) {
          // Platform requires media but correct type is not attached
          const mediaTypeNames = requiredMediaTypes.map(type => {
            if (type === 'image') return 'image'
            if (type === 'video') return 'video'
            if (type === 'document') return 'document'
            if (type === 'gif') return 'GIF'
            return type
          }).join(' or ')
          
          issues.push({
            platform,
            platformDisplayName,
            type: 'error',
            message: `${platformDisplayName}: Requires ${mediaTypeNames} to be attached`
          })
        }
      }
    })
    
    return issues
  }, [content, mediaUrls, selectedPlatforms, socialAccounts])
  
  // Group issues by type
  const errors = validationIssues.filter(i => i.type === 'error')
  const warnings = validationIssues.filter(i => i.type === 'warning')
  const infos = validationIssues.filter(i => i.type === 'info')
  
  // Determine if validation is valid (no errors or warnings, info is okay)
  const isValid = errors.length === 0 && warnings.length === 0
  
  // Notify parent of validation status change
  React.useEffect(() => {
    onValidationChange?.(isValid)
  }, [isValid, onValidationChange])
  
  const [isExpanded, setIsExpanded] = React.useState(false)
  
  // Determine bar color based on highest severity
  let barColor = 'bg-blue-50 border-blue-200'
  let iconColor = 'text-blue-600'
  let textColor = 'text-blue-900'
  let Icon = Info
  
  const isSuccess = validationIssues.length === 0 || (errors.length === 0 && warnings.length === 0 && infos.length === 0)
  
  if (isSuccess) {
    barColor = 'bg-green-50 border-green-200'
    iconColor = 'text-green-600'
    textColor = 'text-green-900'
    Icon = CheckCircle
  } else if (errors.length > 0) {
    barColor = 'bg-red-50 border-red-200'
    iconColor = 'text-red-600'
    textColor = 'text-red-900'
    Icon = AlertCircle
  } else if (warnings.length > 0) {
    barColor = 'bg-amber-50 border-amber-200'
    iconColor = 'text-amber-600'
    textColor = 'text-amber-900'
    Icon = AlertCircle
  }
  
  const totalIssues = errors.length + warnings.length + infos.length
  const hasExpandableContent = !isSuccess && (totalIssues > 1 || errors.length > 0)
  
  return (
    <div className={cn(
      "border rounded-lg overflow-hidden",
      barColor,
      className
    )}>
      {/* Always visible single line - fixed height */}
      <div 
        className={cn(
          "flex items-center gap-3 p-3 h-[52px] box-border",
          hasExpandableContent && "cursor-pointer hover:opacity-80"
        )}
        onClick={() => hasExpandableContent && setIsExpanded(!isExpanded)}
      >
        <Icon className={cn("h-5 w-5 flex-shrink-0", iconColor)} />
        <div className="flex-1 min-w-0">
          {isSuccess ? (
            <p className={cn("text-sm font-medium", textColor)}>Validated</p>
          ) : errors.length > 0 ? (
            <p className={cn("text-sm font-medium", textColor)}>
              {errors.length} error{errors.length > 1 ? 's' : ''} found
            </p>
          ) : warnings.length > 0 ? (
            <p className={cn("text-sm font-medium", textColor)}>
              {warnings.length} warning{warnings.length > 1 ? 's' : ''} found
            </p>
          ) : infos.length > 0 ? (
            <p className={cn("text-sm", textColor)}>
              {infos[0].message}
            </p>
          ) : null}
        </div>
        {hasExpandableContent && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setIsExpanded(!isExpanded)
            }}
            className="flex-shrink-0"
          >
            {isExpanded ? (
              <ChevronUp className={cn("h-4 w-4", iconColor)} />
            ) : (
              <ChevronDown className={cn("h-4 w-4", iconColor)} />
            )}
          </button>
        )}
      </div>
      
      {/* Expandable details */}
      {isExpanded && hasExpandableContent && (
        <div className="px-3 pb-3 pt-0 border-t border-current/20">
          <div className="space-y-2 pt-3">
            {/* Errors */}
            {errors.map((issue, index) => (
              <p key={`error-${index}`} className={cn("text-sm font-medium", textColor)}>
                {issue.message}
              </p>
            ))}
            
            {/* Warnings */}
            {warnings.map((issue, index) => (
              <p key={`warning-${index}`} className={cn("text-sm", textColor)}>
                {issue.message}
              </p>
            ))}
            
            {/* Infos */}
            {infos.map((issue, index) => (
              <p key={`info-${index}`} className={cn("text-sm", textColor)}>
                {issue.message}
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

