'use client'

import React from 'react'
import { FileText } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PlatformOptimizationTabs } from './platform-optimization-tabs'
import { SocialAccount } from '@/types/database'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
  isGenerating?: boolean
  generatingText?: string
  isReadOnly?: boolean
  refinementMode?: 'text' | 'image'
  // Draft actions props
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isLoadingDrafts?: boolean
  // Platform optimization props
  platformTexts?: Record<string, string>
  onPlatformTextsChange?: (texts: Record<string, string>) => void
  activeTab?: string  // 'base' or platform name (lowercase)
  onActiveTabChange?: (tab: string) => void
  onAddPlatformTab?: (platformKey: string) => void
  onRemovePlatformTab?: (platformKey: string) => void
  selectedPlatforms?: string[]
  socialAccounts?: SocialAccount[]
  isOptimizingPlatforms?: boolean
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
  // Topic reference
  topicTitle?: string | null
}

export function PostContentEditor({
  content,
  onChange,
  isGenerating = false,
  generatingText,
  isReadOnly = false,
  onShowDraftSelection,
  onSaveDraft,
  isSavingDraft = false,
  isLoadingDrafts = false,
  // Platform optimization props
  platformTexts = {},
  onPlatformTextsChange,
  activeTab = 'base',
  onActiveTabChange,
  onAddPlatformTab,
  onRemovePlatformTab,
  selectedPlatforms = [],
  socialAccounts = [],
  isOptimizingPlatforms = false,
  // Validation props
  mediaUrls = [],
  onValidationChange,
  onPlatformValidationsChange,
  reelsPlatforms = [],
  isPlatformOptimized = false,
  optimizedPlatformTexts,
  contentOverride,
  hideActionsBar = false,
  pinterestBoardIds,
  topicTitle,
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor.postContent')

  // Handler for platform text changes - used by PlatformOptimizationTabs
  const handlePlatformTextsChange = React.useCallback((texts: Record<string, string>) => {
    if (onPlatformTextsChange) {
      onPlatformTextsChange(texts)
    }
  }, [onPlatformTextsChange])

  return (
    <div className="flex flex-col gap-3">
      {/* Header with label and icon */}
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
        {topicTitle && (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 truncate max-w-[250px]">
                  {topicTitle}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom">{topicTitle}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
      </div>

      {/* Platform Optimization Tabs with integrated Validation Bar */}
      <PlatformOptimizationTabs
        baseContent={content}
        onBaseContentChange={onChange}
        platformTexts={platformTexts}
        onPlatformTextsChange={handlePlatformTextsChange}
        activeTab={activeTab}
        onActiveTabChange={onActiveTabChange || (() => {})}
        onAddPlatformTab={onAddPlatformTab || (() => {})}
        onRemovePlatformTab={onRemovePlatformTab || (() => {})}
        selectedPlatforms={selectedPlatforms}
        socialAccounts={socialAccounts}
        isReadOnly={isReadOnly}
        isOptimizing={isOptimizingPlatforms || isGenerating}
        optimizingText={isGenerating ? generatingText : undefined}
        onShowDraftSelection={onShowDraftSelection}
        onSaveDraft={onSaveDraft}
        isSavingDraft={isSavingDraft}
        isLoadingDrafts={isLoadingDrafts}
        // Validation props
        mediaUrls={mediaUrls}
        onValidationChange={onValidationChange}
        onPlatformValidationsChange={onPlatformValidationsChange}
        reelsPlatforms={reelsPlatforms}
        isPlatformOptimized={isPlatformOptimized}
        optimizedPlatformTexts={optimizedPlatformTexts}
        contentOverride={contentOverride}
        hideActionsBar={hideActionsBar}
        pinterestBoardIds={pinterestBoardIds}
      />
    </div>
  )
}
