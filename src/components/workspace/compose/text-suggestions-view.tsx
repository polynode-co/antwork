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
}

export function TextSuggestionsView({
  suggestions,
  onAcceptChunk,
  onDiscardChunk,
  onAcceptAll,
  onDiscardAll,
  hasPendingChanges,
  minHeight = 350,
}: TextSuggestionsViewProps) {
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
    <div className="flex flex-col" style={{ minHeight: `${minHeight}px`, maxHeight: `${minHeight}px` }}>
      <div className="post-textarea-scrollbar flex-1 overflow-y-auto pr-6 py-2 relative">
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

