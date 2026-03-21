'use client'

import React from 'react'
import { Loader2, Save } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'

interface PostActionsBarProps {
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isGenerating?: boolean
  // Character count props
  characterCount?: number
  maxLength?: number
}

export function PostActionsBar({
  onSaveDraft,
  isSavingDraft = false,
  isGenerating = false,
  characterCount = 0,
  maxLength = 3000,
}: PostActionsBarProps) {
  const tActions = useTranslations('compose.actions')

  return (
    <div className={cn(
      "flex items-center justify-between gap-1.5 px-4 py-2 border-t border-gray-200 dark:border-palette-cream/10",
      isGenerating && "opacity-50 pointer-events-none"
    )}>
      {/* Left Side - Action Buttons */}
      <div className="flex items-center gap-2">
        {onSaveDraft && (
          <button
            onClick={onSaveDraft}
            disabled={isSavingDraft || isGenerating}
            className="flex items-center gap-1.5 text-[13px] text-gray-500 dark:text-palette-cream/50 hover:text-gray-700 dark:hover:text-palette-cream/70 transition-colors disabled:opacity-50"
          >
            {isSavingDraft ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{tActions('saveDraft')}</span>
          </button>
        )}
      </div>

      {/* Right Side - Character Count */}
      <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-palette-cream/70">
        <span className={cn(
          "font-medium tabular-nums",
          characterCount > maxLength * 0.9 ? 'text-palette-orange' : '',
          characterCount > maxLength ? 'text-red-600 dark:text-red-400 font-semibold' : ''
        )}>
          {characterCount}
        </span>
        <span className="text-gray-400 dark:text-palette-cream/50">/</span>
        <span className="text-gray-400 dark:text-palette-cream/50">{maxLength}</span>
      </div>
    </div>
  )
}
