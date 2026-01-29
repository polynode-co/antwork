'use client'

import React from 'react'
import { Loader2, FileText, Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { PostActionsBar } from './post-actions-bar'
import { PlatformContentTabs } from './platform-content-tabs'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { SocialAccount } from '@/types/database'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
  isGenerating?: boolean
  refinementMode?: 'text' | 'image'
  onHeightChange?: (height: number) => void
  initialHeight?: number
  // Draft actions props
  onShowDraftSelection?: () => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  isLoadingDrafts?: boolean
  // Platform optimization props
  isPlatformOptimized?: boolean
  onPlatformOptimizedChange?: (enabled: boolean) => void
  platformTexts?: Record<string, string>
  onPlatformTextsChange?: (texts: Record<string, string>) => void
  activePlatformTab?: string | null
  onActivePlatformTabChange?: (platformId: string) => void
  selectedPlatforms?: string[]
  socialAccounts?: SocialAccount[]
  onAIOptimizeAll?: () => void
  isOptimizingPlatforms?: boolean
}

export function PostContentEditor({
  content,
  onChange,
  maxLength = 3000,
  placeholder,
  isGenerating = false,
  refinementMode = 'text',
  onHeightChange,
  initialHeight,
  onShowDraftSelection,
  onSaveDraft,
  isSavingDraft = false,
  isLoadingDrafts = false,
  // Platform optimization props
  isPlatformOptimized = false,
  onPlatformOptimizedChange,
  platformTexts = {},
  onPlatformTextsChange,
  activePlatformTab = null,
  onActivePlatformTabChange,
  selectedPlatforms = [],
  socialAccounts = [],
  onAIOptimizeAll,
  isOptimizingPlatforms = false,
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor.postContent')
  const tOptimization = useTranslations('compose.platformOptimization')
  const [isDraggingOver, setIsDraggingOver] = React.useState(false)
  const [cursorPosition, setCursorPosition] = React.useState<number>(0)
  
  const displayPlaceholder = placeholder || t('placeholder')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const savedHeightRef = React.useRef<number | null>(initialHeight || null)
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null)

  // Save and restore textarea height when generating
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    // With height: 100%, the textarea maintains its size automatically
    // Just manage overflow state
    if (isGenerating) {
      textarea.style.overflow = 'hidden'
    } else {
      textarea.style.overflow = ''
    }
  }, [isGenerating])

  // Restore initial height when component mounts or initialHeight changes
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    // With height: 100%, the textarea should fill its container naturally
    // No need to set explicit heights
  }, [initialHeight, onHeightChange])

  // Track height changes when not generating and report to parent
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    const handleResize = () => {
      if (!isGenerating) {
        const currentHeight = textarea.offsetHeight
        // Only update if height actually changed (user resized)
        if (currentHeight !== savedHeightRef.current) {
          savedHeightRef.current = currentHeight
          onHeightChange?.(currentHeight)
        }
      }
    }

    // Set up resize observer to track manual resizing
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserverRef.current = resizeObserver
    resizeObserver.observe(textarea)

    // Report initial height if we don't have a saved one
    if (!isGenerating && !savedHeightRef.current) {
      const initialHeight = textarea.offsetHeight
      savedHeightRef.current = initialHeight
      onHeightChange?.(initialHeight)
    }

    return () => {
      resizeObserver.disconnect()
    }
  }, [isGenerating, onHeightChange])

  const handleDragOver = (e: React.DragEvent<HTMLTextAreaElement>) => {
    // Only allow drag and drop in text refinement mode
    if (refinementMode === 'text' && !isGenerating) {
      e.preventDefault()
      e.stopPropagation()
      setIsDraggingOver(true)
      e.dataTransfer.dropEffect = 'copy'
    }
  }

  const handleDragLeave = (e: React.DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingOver(false)
  }

  const handleDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDraggingOver(false)

    // Only allow drop in text refinement mode
    if (refinementMode !== 'text' || isGenerating) {
      return
    }

    // Get the media URL from drag data
    const mediaUrl = e.dataTransfer.getData('text/plain')
    if (!mediaUrl) {
      return
    }

    // Get cursor position in textarea
    const textarea = e.currentTarget
    const cursorPosition = textarea.selectionStart || content.length

    // Insert the media URL at cursor position
    const beforeCursor = content.substring(0, cursorPosition)
    const afterCursor = content.substring(cursorPosition)
    
    // Add a space before if needed
    const spaceBefore = beforeCursor.length > 0 && !beforeCursor.endsWith(' ') && !beforeCursor.endsWith('\n') ? ' ' : ''
    // Add a space after if needed
    const spaceAfter = afterCursor.length > 0 && !afterCursor.startsWith(' ') && !afterCursor.startsWith('\n') ? ' ' : ''
    
    const newContent = `${beforeCursor}${spaceBefore}${mediaUrl}${spaceAfter}${afterCursor}`
    
    // Check if new content exceeds maxLength
    if (newContent.length <= maxLength) {
      onChange(newContent)
      
      // Set cursor position after inserted URL
      setTimeout(() => {
        const newCursorPosition = cursorPosition + spaceBefore.length + mediaUrl.length + spaceAfter.length
        textarea.setSelectionRange(newCursorPosition, newCursorPosition)
        textarea.focus()
      }, 0)
    }
  }

  // Track cursor position
  const handleSelectionChange = () => {
    if (textareaRef.current) {
      setCursorPosition(textareaRef.current.selectionStart)
    }
  }

  // Handle emoji insertion
  const handleEmojiSelect = (emoji: string) => {
    const textarea = textareaRef.current
    if (!textarea || isGenerating) return

    // Use the tracked cursor position
    const position = cursorPosition

    // Insert emoji at cursor position
    const beforeCursor = content.substring(0, position)
    const afterCursor = content.substring(position)
    
    const newContent = `${beforeCursor}${emoji}${afterCursor}`
    
    // Check if new content exceeds maxLength
    if (newContent.length <= maxLength) {
      onChange(newContent)
      
      // Set cursor position after inserted emoji
      setTimeout(() => {
        const newCursorPosition = position + emoji.length
        textarea.setSelectionRange(newCursorPosition, newCursorPosition)
        textarea.focus()
        setCursorPosition(newCursorPosition)
      }, 0)
    }
  }

  
  // Handler for platform text changes
  const handlePlatformTextChange = React.useCallback((platformId: string, text: string) => {
    if (onPlatformTextsChange) {
      onPlatformTextsChange({
        ...platformTexts,
        [platformId]: text
      })
    }
  }, [platformTexts, onPlatformTextsChange])

  // Check if platform optimization can be enabled (requires at least 2 platforms)
  const canEnablePlatformOptimization = selectedPlatforms.length >= 2

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Header with label, icon, and optimization toggle */}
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

        {/* Platform Optimization Toggle and Generate Button */}
        {onPlatformOptimizedChange && canEnablePlatformOptimization && (
          <div className="flex items-center gap-3">
            <Switch
              id="platform-optimization"
              checked={isPlatformOptimized}
              onCheckedChange={onPlatformOptimizedChange}
              disabled={isGenerating || isOptimizingPlatforms}
              className="data-[state=checked]:bg-palette-orange"
            />
            <Label
              htmlFor="platform-optimization"
              className="text-xs text-palette-dark/70 dark:text-palette-cream/70 cursor-pointer"
            >
              {tOptimization('toggle')}
            </Label>

            {/* Generate with AI Button */}
            {onAIOptimizeAll && (
              <Button
                onClick={onAIOptimizeAll}
                disabled={isGenerating || isOptimizingPlatforms}
                size="sm"
                className={cn(
                  "gap-1.5 ml-2",
                  "bg-gray-900 hover:bg-gray-800 text-white",
                  "dark:bg-palette-orange dark:hover:bg-palette-orange/90 dark:text-white"
                )}
              >
                {isOptimizingPlatforms ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {tOptimization('generateWithAI')}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Platform Content Tabs (when optimization is enabled) */}
      {isPlatformOptimized && selectedPlatforms.length >= 2 ? (
        <PlatformContentTabs
          selectedPlatforms={selectedPlatforms}
          socialAccounts={socialAccounts}
          platformTexts={platformTexts}
          activePlatformTab={activePlatformTab}
          baseContent={content}
          onPlatformTabChange={onActivePlatformTabChange || (() => {})}
          onPlatformTextChange={handlePlatformTextChange}
          isOptimizing={isOptimizingPlatforms}
          onShowDraftSelection={onShowDraftSelection}
          onSaveDraft={onSaveDraft}
          isSavingDraft={isSavingDraft}
          isLoadingDrafts={isLoadingDrafts}
        />
      ) : (
        /* Default Textarea Container */
        <div className={cn(
          "rounded-lg border shadow-sm transition-all duration-200 relative overflow-visible flex-1 min-h-[546px] flex flex-col",
          isGenerating
            ? "border-palette-orange/30 bg-gray-200 dark:bg-[#3a3a3a]/50 dark:border-palette-orange/40"
            : "border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a] hover:border-palette-orange/40 dark:hover:border-palette-orange/50 hover:shadow-md",
          isDraggingOver && refinementMode === 'text' && !isGenerating
            ? "ring-2 ring-palette-orange ring-offset-2 dark:ring-offset-background border-palette-orange/60 dark:border-palette-orange/70 shadow-lg"
            : ""
        )}>
          <div className="pt-4 pl-4 pb-4 pr-0.5 relative flex-1 min-h-0 flex flex-col">
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => {
                const newValue = e.target.value
                if (newValue.length <= maxLength) {
                  onChange(newValue)
                }
              }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onSelect={handleSelectionChange}
              onClick={handleSelectionChange}
              onKeyUp={handleSelectionChange}
              maxLength={maxLength}
              disabled={isGenerating}
              className={cn(
                "post-textarea-scrollbar border-0 bg-transparent whitespace-pre-wrap overflow-y-auto pt-0 pl-0 pr-0 pb-4 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md flex-1",
                "text-base leading-relaxed tracking-wide font-normal",
                "placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 placeholder:font-normal placeholder:text-sm",
                isGenerating ? "text-gray-500 dark:text-palette-cream/70" : "text-palette-dark dark:text-palette-cream"
              )}
              onFocus={() => {
              }}
              placeholder={content.length === 0 ? displayPlaceholder : placeholder || displayPlaceholder}
              style={{
                resize: 'none',
                height: '100%'
              }}
            />

            {/* Loading Overlay */}
            {isGenerating && (
              <div className="absolute inset-0 bg-gray-200/80 dark:bg-[#3a3a3a]/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
                <div className="flex flex-col items-center gap-3">
                  <div className="relative">
                    <Loader2 className="h-8 w-8 animate-spin text-palette-orange" />
                    <Sparkles className="h-4 w-4 absolute -top-1 -right-1 text-palette-orange animate-pulse" />
                  </div>
                  <p className="text-palette-dark dark:text-palette-cream text-sm font-medium">{t('refiningContent')}</p>
                </div>
              </div>
            )}
          </div>

          {/* Actions Bar */}
          <PostActionsBar
            onShowDraftSelection={onShowDraftSelection}
            onSaveDraft={onSaveDraft}
            isSavingDraft={isSavingDraft}
            isLoadingDrafts={isLoadingDrafts}
            isGenerating={isGenerating}
            characterCount={content.length}
            maxLength={maxLength}
            onEmojiSelect={handleEmojiSelect}
          />
        </div>
      )}
    </div>
  )
}

