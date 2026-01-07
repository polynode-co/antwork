'use client'

import React from 'react'
import { Loader2, FileText, Sparkles, Save } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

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
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor.postContent')
  const tActions = useTranslations('compose.actions')
  const [isDraggingOver, setIsDraggingOver] = React.useState(false)
  
  const displayPlaceholder = placeholder || t('placeholder')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const savedHeightRef = React.useRef<number | null>(initialHeight || null)
  const resizeObserverRef = React.useRef<ResizeObserver | null>(null)

  // Save and restore textarea height when generating
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    if (isGenerating) {
      // When generating starts, save current height if not already saved
      if (!savedHeightRef.current) {
        savedHeightRef.current = textarea.offsetHeight
      }
      // Lock the height to the saved value
      textarea.style.height = `${savedHeightRef.current}px`
      textarea.style.overflow = 'hidden'
    } else {
      // When generating stops, restore normal behavior
      if (savedHeightRef.current) {
        textarea.style.height = ''
        textarea.style.overflow = ''
        // Update saved height to current height for next time
        savedHeightRef.current = textarea.offsetHeight
      }
    }
  }, [isGenerating])

  // Restore initial height when component mounts or initialHeight changes
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:useEffect-initialHeight',message:'Initial height effect triggered',data:{initialHeight,savedHeightCurrent:savedHeightRef.current,shouldApply:initialHeight && initialHeight !== savedHeightRef.current,textareaOffsetHeight:textarea.offsetHeight},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
    // #endregion

    if (initialHeight && initialHeight !== savedHeightRef.current) {
      // Temporarily disconnect ResizeObserver to prevent it from firing during programmatic height change
      if (resizeObserverRef.current) {
        resizeObserverRef.current.disconnect()
      }
      
      // Lock the textarea to the saved height to prevent content-based auto-sizing
      textarea.style.height = `${initialHeight}px`
      textarea.style.minHeight = `${initialHeight}px`
      textarea.style.maxHeight = `${initialHeight}px`
      // Update savedHeightRef BEFORE calling onHeightChange to prevent ResizeObserver loop
      savedHeightRef.current = initialHeight
      onHeightChange?.(initialHeight)
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:useEffect-initialHeight-applied',message:'Applied initial height with locked dimensions',data:{appliedHeight:initialHeight},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2'})}).catch(()=>{});
      // #endregion
      
      // Reconnect ResizeObserver after applying height
      if (resizeObserverRef.current) {
        resizeObserverRef.current.observe(textarea)
      }
    }
  }, [initialHeight, onHeightChange])

  // Track height changes when not generating and report to parent
  React.useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    // #region agent log
    fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:useEffect-resizeObserver-setup',message:'Setting up ResizeObserver',data:{isGenerating,savedHeightCurrent:savedHeightRef.current,textareaOffsetHeight:textarea.offsetHeight},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
    // #endregion

    const handleResize = () => {
      if (!isGenerating) {
        const currentHeight = textarea.offsetHeight
        // #region agent log
        fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:handleResize',message:'ResizeObserver callback fired',data:{currentHeight,savedHeightCurrent:savedHeightRef.current,willUpdate:currentHeight !== savedHeightRef.current},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
        // Only update if height actually changed (user resized)
        if (currentHeight !== savedHeightRef.current) {
          savedHeightRef.current = currentHeight
          onHeightChange?.(currentHeight)
          // #region agent log
          fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:handleResize-called-onHeightChange',message:'Called onHeightChange from ResizeObserver',data:{newHeight:currentHeight},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
          // #endregion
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
      // #region agent log
      fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:useEffect-resizeObserver-initial-report',message:'Reported initial height to parent',data:{reportedHeight:initialHeight},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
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

  
  return (
    <div className="flex flex-col gap-3 h-full">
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
        {/* Draft Actions - Icon only buttons */}
        {(onShowDraftSelection || onSaveDraft) && (
          <div className="flex items-center gap-2">
            {/* Load Draft Button */}
            {onShowDraftSelection && (
              <Button
                variant="outline"
                size="icon"
                onClick={onShowDraftSelection}
                className="h-9 w-9 border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a] text-gray-700 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#2a2a2a]/80 hover:border-gray-300 dark:hover:border-palette-cream/20 shadow-sm"
                disabled={isLoadingDrafts}
                title={isLoadingDrafts ? tActions('loading') : tActions('loadDraft')}
              >
                {isLoadingDrafts ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
              </Button>
            )}

            {/* Save Draft Button */}
            {onSaveDraft && (
              <Button
                variant="outline"
                size="icon"
                onClick={onSaveDraft}
                disabled={isSavingDraft}
                className="h-9 w-9 border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-[#2a2a2a] text-gray-700 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-[#2a2a2a]/80 hover:border-gray-300 dark:hover:border-palette-cream/20 shadow-sm"
                title={tActions('saveDraft')}
              >
                {isSavingDraft ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Textarea Container */}
      <div className={cn(
        "rounded-lg border shadow-sm transition-all duration-200 relative overflow-visible flex-1 min-h-0 flex flex-col",
        isGenerating 
          ? "border-palette-orange/30 bg-gray-200 dark:bg-[#3a3a3a]/50 dark:border-palette-orange/40" 
          : "border-gray-300 dark:border-palette-cream/10 bg-gray-100 dark:bg-[#3a3a3a] hover:border-palette-orange/40 dark:hover:border-palette-orange/50 hover:shadow-md",
        isDraggingOver && refinementMode === 'text' && !isGenerating 
          ? "ring-2 ring-palette-orange ring-offset-2 dark:ring-offset-background border-palette-orange/60 dark:border-palette-orange/70 shadow-lg" 
          : ""
      )}>
        <div className="pt-4 px-4 pb-2 pr-6 relative flex-1 min-h-0 flex flex-col">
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
            maxLength={maxLength}
            disabled={isGenerating}
            className={cn(
              "post-textarea-scrollbar border-0 bg-transparent whitespace-pre-wrap overflow-y-auto p-0 pr-2 pb-3 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md flex-1",
              "text-base leading-relaxed tracking-wide font-normal",
              "placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 placeholder:font-normal placeholder:text-sm",
              isGenerating ? "text-gray-500 dark:text-palette-cream/70" : "text-palette-dark dark:text-palette-cream"
            )}
            // #region agent log
            onFocus={() => {
              fetch('http://127.0.0.1:7243/ingest/17acadd0-b16a-4bc9-80d6-5d2e3c1c29a3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'post-content-editor.tsx:textarea-focus',message:'Textarea focused',data:{isGenerating,disabled:isGenerating,contentLength:content.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'E'})}).catch(()=>{});
            }}
            // #endregion
            placeholder={content.length === 0 ? displayPlaceholder : placeholder || displayPlaceholder}
            style={{ 
              resize: 'none',
              minHeight: initialHeight ? `${initialHeight}px` : '500px'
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
          
          {/* Character Count */}
          <div className={cn(
            "absolute bottom-[6px] right-[6px] text-xs px-2 py-1 rounded-md z-20 pointer-events-none flex items-center gap-1.5",
            isGenerating 
              ? "text-gray-600 dark:text-palette-cream/70 bg-gray-200 dark:bg-[#3a3a3a]/50" 
              : "text-gray-600 dark:text-palette-cream/70 bg-gray-100 dark:bg-[#3a3a3a] border border-gray-200/50 dark:border-palette-cream/10"
          )}>
            <span className={cn(
              "font-medium tabular-nums",
              content.length > maxLength * 0.9 ? 'text-palette-orange' : '',
              content.length > maxLength ? 'text-red-600 dark:text-red-400 font-semibold' : ''
            )}>
              {content.length}
            </span>
            <span className="text-gray-400 dark:text-palette-cream/50">/</span>
            <span className="text-gray-400 dark:text-palette-cream/50">{maxLength}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

