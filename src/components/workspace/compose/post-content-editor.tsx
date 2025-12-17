'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
  isGenerating?: boolean
  refinementMode?: 'text' | 'image'
  onHeightChange?: (height: number) => void
  initialHeight?: number
}

export function PostContentEditor({
  content,
  onChange,
  maxLength = 3000,
  placeholder = 'Post content...',
  isGenerating = false,
  refinementMode = 'text',
  onHeightChange,
  initialHeight,
}: PostContentEditorProps) {
  const [isDraggingOver, setIsDraggingOver] = React.useState(false)
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)
  const savedHeightRef = React.useRef<number | null>(initialHeight || null)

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

    if (initialHeight && initialHeight !== savedHeightRef.current) {
      // Restore the saved height
      textarea.style.height = `${initialHeight}px`
      savedHeightRef.current = initialHeight
      onHeightChange?.(initialHeight)
    }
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

  return (
    <div className={cn(
      "rounded-lg border border-gray-300 pt-4 px-4 pb-2 pr-6 relative overflow-visible",
      isGenerating ? "bg-gray-200" : "bg-gray-100",
      isDraggingOver && refinementMode === 'text' && !isGenerating ? "ring-2 ring-purple-500 ring-offset-2" : ""
    )}>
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
          "post-textarea-scrollbar border-0 bg-transparent whitespace-pre-wrap min-h-[350px] max-h-[800px] overflow-y-auto p-0 pr-2 pb-3 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md",
          "text-sm leading-relaxed tracking-wide font-normal",
          "placeholder:text-gray-400 placeholder:font-normal",
          isGenerating ? "text-gray-400" : "text-gray-900"
        )}
        placeholder={placeholder}
        style={{ 
          resize: isGenerating ? 'none' : 'vertical', 
          minHeight: '350px', 
          maxHeight: '800px'
        }}
      />
      {isGenerating && (
        <div className="absolute inset-0 bg-gray-200/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-gray-600" />
            <p className="text-gray-600 text-sm font-medium">Refining content...</p>
          </div>
        </div>
      )}
      <div className={cn(
        "absolute bottom-[6px] right-[50px] text-sm px-1 z-20 pointer-events-none flex items-center h-4",
        isGenerating ? "text-gray-600 bg-gray-200" : "text-gray-600 bg-gray-100"
      )}>
        <span className={content.length > maxLength ? 'text-red-600' : ''}>
          {content.length} / {maxLength}
        </span>
      </div>
    </div>
  )
}

