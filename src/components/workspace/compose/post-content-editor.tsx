'use client'

import React from 'react'
import { FileText } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PlatformOptimizationTabs } from './platform-optimization-tabs'
import { SocialAccount } from '@/types/database'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
  isGenerating?: boolean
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
}

export function PostContentEditor({
  content,
  onChange,
  isGenerating = false,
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
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor.postContent')

  // Handler for platform text changes - used by PlatformOptimizationTabs
  const handlePlatformTextsChange = React.useCallback((texts: Record<string, string>) => {
    if (onPlatformTextsChange) {
      onPlatformTextsChange(texts)
    }
  }, [onPlatformTextsChange])

  return (
    <div className="flex flex-col gap-3 flex-1 min-h-0">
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
      </div>

      {/* Platform Optimization Tabs - Always show */}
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
        onShowDraftSelection={onShowDraftSelection}
        onSaveDraft={onSaveDraft}
        isSavingDraft={isSavingDraft}
        isLoadingDrafts={isLoadingDrafts}
      />
    </div>
  )
}
