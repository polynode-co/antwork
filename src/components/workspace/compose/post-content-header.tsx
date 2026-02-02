'use client'

import React from 'react'
import { FileText } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'

interface PostContentHeaderProps {
  isPlatformOptimized: boolean
  onPlatformOptimizedChange?: (checked: boolean) => void
  canEnablePlatformOptimization: boolean
  isDisabled?: boolean
}

/**
 * Header component for post content section.
 * Shows title, subtitle, and platform optimization toggle.
 * Extracted to be reusable in both PostContentEditor and TextSuggestionsView.
 */
export function PostContentHeader({
  isPlatformOptimized,
  onPlatformOptimizedChange,
  canEnablePlatformOptimization,
  isDisabled = false,
}: PostContentHeaderProps) {
  const t = useTranslations('compose.editor.postContent')
  const tOptimization = useTranslations('compose.platformOptimization')

  return (
    <div className="flex items-center justify-between gap-2 px-1 flex-shrink-0">
      <div className="flex items-center gap-2 text-palette-dark dark:text-palette-cream">
        <div className="p-1.5 rounded-md bg-palette-orange/10 dark:bg-palette-orange/20 border border-palette-orange/20 dark:border-palette-orange/30">
          <FileText className="h-4 w-4 text-palette-orange" />
        </div>
        <div className="flex flex-col">
          <label className="text-sm font-semibold text-palette-dark dark:text-palette-cream leading-tight">
            {t('title')}
          </label>
          <span className="text-xs text-palette-dark/60 dark:text-palette-cream/60 font-normal">
            {t('subtitle')}
          </span>
        </div>
      </div>

      {/* Platform Optimization Toggle */}
      {onPlatformOptimizedChange && canEnablePlatformOptimization && (
        <div className="flex items-center gap-3">
          <Switch
            id="platform-optimization-header"
            checked={isPlatformOptimized}
            onCheckedChange={onPlatformOptimizedChange}
            disabled={isDisabled}
            className="data-[state=checked]:bg-palette-orange"
          />
          <Label
            htmlFor="platform-optimization-header"
            className="text-xs text-palette-dark/70 dark:text-palette-cream/70 cursor-pointer"
          >
            {tOptimization('toggle')}
          </Label>
        </div>
      )}
    </div>
  )
}
