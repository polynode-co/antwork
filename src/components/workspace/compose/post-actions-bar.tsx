'use client'

import React from 'react'
import { Loader2, Save, FolderOpen } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

interface PostActionsBarProps {
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isLoadingDrafts?: boolean
  isGenerating?: boolean
  // Character count props
  characterCount?: number
  maxLength?: number
}

export function PostActionsBar({
  onShowDraftSelection,
  onSaveDraft,
  isSavingDraft = false,
  isLoadingDrafts = false,
  isGenerating = false,
  characterCount = 0,
  maxLength = 3000,
}: PostActionsBarProps) {
  const tActions = useTranslations('compose.actions')

  return (
    <div className={cn(
      "flex items-center justify-between gap-1.5 px-4 py-2.5 border-t border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter rounded-b-lg",
      isGenerating && "opacity-50 pointer-events-none"
    )}>
      {/* Left Side - Action Buttons */}
      <div className="flex items-center gap-2">
        {/* Save Draft Button */}
        {onSaveDraft && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onSaveDraft}
            disabled={isSavingDraft || isGenerating}
            className={cn(
              "h-8 px-3 gap-1.5 hover:bg-gray-200 dark:hover:bg-[#4a4a4a] text-gray-600 dark:text-palette-cream/70 hover:text-palette-dark dark:hover:text-palette-cream transition-colors",
              "border border-gray-200 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a]"
            )}
          >
            {isSavingDraft ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span className="text-xs font-medium">{tActions('saveDraft')}</span>
          </Button>
        )}

        {/* Load Draft Button */}
        {onShowDraftSelection && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onShowDraftSelection}
            disabled={isLoadingDrafts || isGenerating}
            className={cn(
              "h-8 px-3 gap-1.5 hover:bg-gray-200 dark:hover:bg-[#4a4a4a] text-gray-600 dark:text-palette-cream/70 hover:text-palette-dark dark:hover:text-palette-cream transition-colors",
              "border border-gray-200 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a]"
            )}
          >
            {isLoadingDrafts ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderOpen className="h-3.5 w-3.5" />
            )}
            <span className="text-xs font-medium">{tActions('loadDraft')}</span>
          </Button>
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
