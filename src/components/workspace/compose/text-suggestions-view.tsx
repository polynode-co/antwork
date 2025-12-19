'use client'

import React from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TextSuggestions } from '@/lib/text-refinement'

interface TextSuggestionsViewProps {
  suggestions: TextSuggestions
  onAcceptChunk: (chunkId: string) => void
  onDiscardChunk?: (chunkId: string) => void
  onAcceptAll?: () => void
  onDiscardAll?: () => void
  hasPendingChanges: boolean
  minHeight?: number
  onHeightChange?: (height: number) => void
}

export function TextSuggestionsView({
  suggestions,
  onAcceptChunk,
  onDiscardChunk,
  onAcceptAll,
  onDiscardAll,
  hasPendingChanges,
  minHeight = 350,
  onHeightChange,
}: TextSuggestionsViewProps) {
  const [currentHeight, setCurrentHeight] = React.useState(minHeight)
  const [isResizing, setIsResizing] = React.useState(false)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const resizeHandleRef = React.useRef<HTMLDivElement>(null)
  const currentHeightRef = React.useRef(currentHeight)

  // Update current height when minHeight prop changes
  React.useEffect(() => {
    setCurrentHeight(minHeight)
    currentHeightRef.current = minHeight
  }, [minHeight])

  // Sync ref with state
  React.useEffect(() => {
    currentHeightRef.current = currentHeight
  }, [currentHeight])

  // Handle resize drag
  React.useEffect(() => {
    if (!isResizing) return

    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return

      const containerRect = containerRef.current.getBoundingClientRect()
      const newHeight = e.clientY - containerRect.top
      const minAllowedHeight = 200
      const maxAllowedHeight = 1000
      const constrainedHeight = Math.max(minAllowedHeight, Math.min(maxAllowedHeight, newHeight))
      
      setCurrentHeight(constrainedHeight)
      currentHeightRef.current = constrainedHeight
    }

    const handleMouseUp = () => {
      setIsResizing(false)
      if (onHeightChange) {
        onHeightChange(currentHeightRef.current)
      }
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isResizing, onHeightChange])

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsResizing(true)
  }
  // Group chunks into sections for better display
  const sections: Array<{
    type: 'unchanged' | 'change'
    chunks: typeof suggestions.chunks
  }> = []

  let i = 0
  while (i < suggestions.chunks.length) {
    const chunk = suggestions.chunks[i]
    
    if (chunk.type === 'unchanged') {
      sections.push({ type: 'unchanged', chunks: [chunk] })
      i++
    } else if (chunk.type === 'removed') {
      // Check if next chunk is added (replacement)
      const nextChunk = suggestions.chunks[i + 1]
      if (nextChunk && nextChunk.type === 'added') {
        sections.push({ type: 'change', chunks: [chunk, nextChunk] })
        i += 2
      } else {
        // Just a removal
        sections.push({ type: 'change', chunks: [chunk] })
        i++
      }
    } else if (chunk.type === 'added') {
      // Standalone addition
      sections.push({ type: 'change', chunks: [chunk] })
      i++
    }
  }

  return (
    <div 
      ref={containerRef}
      className="flex flex-col relative pb-6" 
      style={{ minHeight: `${currentHeight}px`, maxHeight: `${currentHeight}px` }}
    >
      <div className="post-textarea-scrollbar flex-1 overflow-y-auto pr-6 py-2 relative" style={{ minHeight: 0 }}>
        <div className="text-palette-navy text-base md:text-sm leading-relaxed relative z-0">
          {sections.map((section, sectionIdx) => {
            if (section.type === 'unchanged') {
              return (
                <span key={`section-${sectionIdx}`} className="whitespace-pre-wrap">
                  {section.chunks[0].text}
                </span>
              )
            }

            // Handle change sections
            const addedChunk = section.chunks.find(c => c.type === 'added')
            const removedChunk = section.chunks.find(c => c.type === 'removed')
            const isAccepted = addedChunk?.accepted === true

            // If accepted, just show the added text inline
            if (isAccepted && addedChunk) {
              return (
                <span key={`section-${sectionIdx}`} className="whitespace-pre-wrap">
                  {addedChunk.text}
                </span>
              )
            }

            // Show change in block format with old above new
            return (
              <div 
                key={`section-${sectionIdx}`}
                className="my-2 border border-gray-300 rounded bg-white"
              >
                {/* Old text (removed) */}
                {removedChunk && (
                  <div className="px-3 py-2 bg-red-50 border-b border-gray-200">
                    <div className="text-red-600 line-through whitespace-pre-wrap">
                      {removedChunk.text}
                    </div>
                  </div>
                )}

                {/* New text (added) */}
                {addedChunk && (
                  <div className="px-3 py-2 bg-green-50">
                    <div className="flex items-center justify-between">
                      <div className="flex-1 text-green-700 whitespace-pre-wrap pr-2">
                        {addedChunk.text}
                      </div>
                      <div 
                        className="flex gap-1 flex-shrink-0"
                        style={{ 
                          position: 'relative', 
                          zIndex: 30, 
                          pointerEvents: 'auto',
                          isolation: 'isolate'
                        }}
                      >
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.stopPropagation()
                            e.preventDefault()
                          }}
                          onClick={(e) => {
                            e.stopPropagation()
                            e.preventDefault()
                            if (e.nativeEvent) {
                              e.nativeEvent.stopImmediatePropagation()
                            }
                            onAcceptChunk(addedChunk.id)
                          }}
                          className="inline-flex items-center justify-center w-6 h-6 rounded bg-green-600 hover:bg-green-700 text-white transition-colors"
                          title="Accept suggestion"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        {onDiscardChunk && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.stopPropagation()
                              e.preventDefault()
                            }}
                            onClick={(e) => {
                              e.stopPropagation()
                              e.preventDefault()
                              if (e.nativeEvent) {
                                e.nativeEvent.stopImmediatePropagation()
                              }
                              onDiscardChunk(addedChunk.id)
                            }}
                            className="inline-flex items-center justify-center w-6 h-6 rounded bg-red-600 hover:bg-red-700 text-white transition-colors text-xs font-bold"
                            title="Discard suggestion"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Just a removal with no replacement */}
                {!addedChunk && removedChunk && (
                  <div className="px-3 py-1 text-xs text-gray-600 italic">
                    This text will be removed
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      
      {/* Reserve space for buttons to prevent height changes */}
      <div className="mt-2 flex gap-2 h-[36px]">
        {hasPendingChanges && (
          <>
            {onAcceptAll && (
              <Button
                onClick={onAcceptAll}
                className="text-sm px-3 py-1 bg-green-600 hover:bg-green-700 text-white"
              >
                Apply All Changes
              </Button>
            )}
            {onDiscardAll && (
              <Button
                onClick={onDiscardAll}
                className="text-sm px-3 py-1 bg-gray-500 hover:bg-gray-600 text-white"
              >
                Discard All
              </Button>
            )}
          </>
        )}
      </div>
      
      {/* Resize Handle - positioned at bottom of container */}
      {onHeightChange && (
        <div
          ref={resizeHandleRef}
          onMouseDown={handleResizeStart}
          className={`
            absolute bottom-0 left-0 right-0 h-6 cursor-ns-resize 
            bg-gray-200 hover:bg-gray-300 active:bg-gray-400 
            transition-colors flex items-center justify-center group select-none
            border-t-2 border-gray-400
          `}
          style={{ zIndex: 30, userSelect: 'none', WebkitUserSelect: 'none' }}
          title="⬍ Drag to resize height ⬍"
        >
          <div className="flex items-center gap-1 pointer-events-none">
            <span className="text-xs text-gray-600 font-medium">⬍⬍⬍</span>
          </div>
        </div>
      )}
    </div>
  )
}

export function TextSuggestionsSkeleton() {
  return (
    <div className="post-textarea-scrollbar min-h-[350px] max-h-[350px] overflow-y-auto pr-6 space-y-3 py-2">
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-4/5 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-3/4 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-4/5 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-3/4 bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-full bg-gray-300 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-gray-300 rounded animate-pulse" />
    </div>
  )
}

