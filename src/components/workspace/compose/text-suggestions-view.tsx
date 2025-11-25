'use client'

import React from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { TextSuggestions } from '@/lib/text-refinement'

interface TextSuggestionsViewProps {
  suggestions: TextSuggestions
  onAcceptChunk: (chunkId: string) => void
  onDiscardChunk?: (chunkId: string) => void
  onAcceptAll?: () => void
  onDiscardAll?: () => void
  hasPendingChanges: boolean
}

export function TextSuggestionsView({
  suggestions,
  onAcceptChunk,
  onDiscardChunk,
  onAcceptAll,
  onDiscardAll,
  hasPendingChanges,
}: TextSuggestionsViewProps) {
  return (
    <>
      <div className="post-textarea-scrollbar min-h-[350px] max-h-[350px] overflow-y-auto pr-6 py-2 relative">
        <div className="text-palette-navy text-base md:text-sm whitespace-pre-wrap leading-relaxed relative z-0 pointer-events-none">
          {suggestions.chunks.map((chunk) => {
            if (chunk.type === 'unchanged') {
              return (
                <span key={`${chunk.id}-${chunk.type}`} className="relative z-0 pointer-events-none">
                  {chunk.text}
                </span>
              )
            } else if (chunk.type === 'added') {
              const isAccepted = chunk.accepted === true
              return (
                <span
                  key={`${chunk.id}-${chunk.type}-${isAccepted}`}
                  className={cn(
                    "relative inline-block z-0 pointer-events-none",
                    isAccepted ? "" : "px-1 py-0.5 rounded bg-green-100"
                  )}
                >
                  <span className="relative z-0 pointer-events-none">{chunk.text}</span>
                  {!isAccepted && (
                    <span 
                      className="ml-1 inline-flex gap-1"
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
                          onAcceptChunk(chunk.id)
                        }}
                        className="inline-flex items-center justify-center w-5 h-5 rounded bg-green-500 hover:bg-green-600 text-white transition-colors"
                        title="Accept suggestion"
                      >
                        <Check className="w-3 h-3" />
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
                            onDiscardChunk(chunk.id)
                          }}
                          className="inline-flex items-center justify-center w-5 h-5 rounded bg-red-600 hover:bg-red-700 text-white transition-colors text-xs"
                          title="Discard suggestion"
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  )}
                </span>
              )
            } else if (chunk.type === 'removed') {
              return (
                <span
                  key={`${chunk.id}-${chunk.type}`}
                  className="px-1 py-0.5 rounded bg-red-100 line-through text-red-600 relative z-0 pointer-events-none"
                >
                  {chunk.text}
                </span>
              )
            }
            return null
          })}
        </div>
      </div>
      {hasPendingChanges && (
        <div className="mt-2 flex gap-2">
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
        </div>
      )}
    </>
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

