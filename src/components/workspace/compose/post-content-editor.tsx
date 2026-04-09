'use client'

import React from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PlatformOptimizationTabs } from './platform-optimization-tabs'
import { SocialAccount, WorkspaceContact, UserTag } from '@/types/database'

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
  onSaveDraft?: () => void
  isSavingDraft?: boolean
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
  // Mention autocomplete
  contacts?: WorkspaceContact[]
  onUserTagsChange?: (tags: UserTag[]) => void
  userTags?: UserTag[]
}

export function PostContentEditor({
  content,
  onChange,
  isGenerating = false,
  generatingText,
  isReadOnly = false,
  onSaveDraft,
  isSavingDraft = false,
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
  contacts,
  onUserTagsChange,
  userTags,
}: PostContentEditorProps) {
  // Handler for platform text changes - used by PlatformOptimizationTabs
  const handlePlatformTextsChange = React.useCallback((texts: Record<string, string>) => {
    if (onPlatformTextsChange) {
      onPlatformTextsChange(texts)
    }
  }, [onPlatformTextsChange])

  return (
    <div className="flex flex-col gap-3">
      {/* Topic badge - only shown when a topic is referenced */}
      {topicTitle && (
        <div className="flex items-center px-1 flex-shrink-0">
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 truncate max-w-[240px]">
                  {topicTitle}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom">{topicTitle}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      )}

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
        onSaveDraft={onSaveDraft}
        isSavingDraft={isSavingDraft}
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
        contacts={contacts}
        onUserTagsChange={onUserTagsChange}
        userTags={userTags}
      />
    </div>
  )
}
