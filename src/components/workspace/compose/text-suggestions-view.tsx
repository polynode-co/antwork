'use client'

import React from 'react'
import { Check, X } from 'lucide-react'
import { TextSuggestions } from '@/lib/text-refinement'
import { useTranslations } from 'next-intl'

interface TextSuggestionsViewProps {
  suggestions: TextSuggestions
  onAcceptChunk: (chunkId: string) => void
  onDiscardChunk?: (chunkId: string) => void
  hasPendingChanges: boolean
  isReadOnly?: boolean
}

export function TextSuggestionsView({
  suggestions,
  onAcceptChunk,
  onDiscardChunk,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  hasPendingChanges: _hasPendingChanges,
  isReadOnly = false,
}: TextSuggestionsViewProps) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const t = useTranslations('compose.suggestions')

  // Group chunks into change sections
  const changeSections: Array<{
    id: string
    removedChunk?: typeof suggestions.chunks[0]
    addedChunk?: typeof suggestions.chunks[0]
  }> = []

  let i = 0
  while (i < suggestions.chunks.length) {
    const chunk = suggestions.chunks[i]

    if (chunk.type === 'unchanged') {
      i++
    } else if (chunk.type === 'removed') {
      const nextChunk = suggestions.chunks[i + 1]
      if (nextChunk && nextChunk.type === 'added') {
        changeSections.push({
          id: nextChunk.id,
          removedChunk: chunk,
          addedChunk: nextChunk,
        })
        i += 2
      } else {
        changeSections.push({
          id: chunk.id,
          removedChunk: chunk,
        })
        i++
      }
    } else if (chunk.type === 'added') {
      changeSections.push({
        id: chunk.id,
        addedChunk: chunk,
      })
      i++
    }
  }

  // Filter out already accepted changes
  const pendingChanges = changeSections.filter(
    section => !section.addedChunk?.accepted
  )

  // Render action buttons for a change
  const renderButtons = (chunkId: string, isRemoval?: boolean) => {
    if (isReadOnly) return null
    return (
      <span className="inline-flex items-center gap-1 ml-1.5 align-middle flex-shrink-0 whitespace-nowrap">
        {onDiscardChunk && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDiscardChunk(chunkId)
            }}
            className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/60 transition-colors"
            title={t('discardChange')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onAcceptChunk(isRemoval ? chunkId : chunkId)
          }}
          className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-green-100 dark:bg-green-900/40 text-green-600 dark:text-green-400 hover:bg-green-200 dark:hover:bg-green-900/60 transition-colors"
          title={t('acceptChange')}
        >
          <Check className="w-3.5 h-3.5" />
        </button>
      </span>
    )
  }

  // Build the full text view with inline highlights and per-chunk buttons
  const renderFullTextWithHighlights = () => {
    const elements: React.ReactNode[] = []
    let idx = 0

    while (idx < suggestions.chunks.length) {
      const chunk = suggestions.chunks[idx]

      if (chunk.type === 'unchanged') {
        elements.push(
          <span key={`chunk-${idx}`} className="whitespace-pre-wrap">
            {chunk.text}
          </span>
        )
        idx++
        continue
      }

      // Check if this is a removed chunk followed by an added chunk (a substitution pair)
      const nextChunk = suggestions.chunks[idx + 1]
      const isSubstitutionPair = chunk.type === 'removed' && nextChunk?.type === 'added'

      if (isSubstitutionPair && !nextChunk.accepted) {
        // Render substitution pair as a compact stacked block
        elements.push(
          <span key={`pair-${idx}`} className="inline-flex flex-col my-0.5 w-full rounded-md border border-gray-200 dark:border-gray-700 overflow-hidden">
            {/* Removed text */}
            <span className="flex items-start gap-1.5 bg-red-50 dark:bg-red-950/30 px-2.5 py-1 border-b border-gray-200 dark:border-gray-700">
              <span className="text-red-600 dark:text-red-400 line-through whitespace-pre-wrap flex-1 opacity-75 text-[0.94em]">
                {chunk.text}
              </span>
            </span>
            {/* Added text */}
            <span className="flex items-start gap-1.5 bg-green-50 dark:bg-green-950/30 px-2.5 py-1">
              <span className="text-green-700 dark:text-green-300 whitespace-pre-wrap flex-1 text-[0.94em]">
                {nextChunk.text}
              </span>
              {renderButtons(nextChunk.id)}
            </span>
          </span>
        )
        idx += 2 // Skip both chunks
        continue
      }

      // Handle accepted substitution pair (show only the accepted text)
      if (isSubstitutionPair && nextChunk.accepted) {
        elements.push(
          <span key={`chunk-${idx + 1}`} className="whitespace-pre-wrap">
            {nextChunk.text}
          </span>
        )
        idx += 2
        continue
      }

      // Standalone removed chunk (no following added chunk) - e.g., hashtag removal
      if (chunk.type === 'removed') {
        if (chunk.accepted) {
          // Removal was accepted - don't render the text at all (it's deleted)
          idx++
          continue
        }
        elements.push(
          <span key={`chunk-${idx}`} className="inline-flex items-start my-0.5 rounded-md border border-red-200 dark:border-red-800/40 overflow-hidden">
            <span className="flex items-start gap-1.5 bg-red-50 dark:bg-red-950/30 px-2.5 py-1">
              <span className="text-red-600 dark:text-red-400 line-through whitespace-pre-wrap opacity-75 text-[0.94em]">
                {chunk.text}
              </span>
              {renderButtons(chunk.id, true)}
            </span>
          </span>
        )
        idx++
        continue
      }

      // Standalone added chunk (no preceding removed chunk)
      if (chunk.type === 'added') {
        if (chunk.accepted) {
          elements.push(
            <span key={`chunk-${idx}`} className="whitespace-pre-wrap">
              {chunk.text}
            </span>
          )
        } else {
          elements.push(
            <span key={`chunk-${idx}`} className="inline-flex items-start my-0.5 rounded-md border border-green-200 dark:border-green-800/40 overflow-hidden">
              <span className="flex items-start gap-1.5 bg-green-50 dark:bg-green-950/30 px-2.5 py-1">
                <span className="text-green-700 dark:text-green-300 whitespace-pre-wrap text-[0.94em]">
                  {chunk.text}
                </span>
                {renderButtons(chunk.id)}
              </span>
            </span>
          )
        }
        idx++
        continue
      }

      idx++
    }

    return elements
  }

  if (pendingChanges.length === 0) {
    // All changes accepted, just show the text
    return (
      <div
        ref={containerRef}
        className="flex flex-col relative h-full"
      >
        <div className="flex-1 overflow-hidden flex flex-col">
          <div className="post-textarea-scrollbar overflow-y-auto flex-1">
            <div className="text-palette-navy dark:text-palette-cream text-base leading-relaxed">
              {renderFullTextWithHighlights()}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="flex flex-col relative h-full"
    >
      {/* Full text preview with highlights - fills remaining space */}
      <div className="flex-1 overflow-hidden flex flex-col">
        <div className="post-textarea-scrollbar overflow-y-auto px-4 py-3 flex-1">
          <div className="text-palette-navy dark:text-palette-cream text-base leading-relaxed">
            {renderFullTextWithHighlights()}
          </div>
        </div>
      </div>
    </div>
  )
}

export function TextSuggestionsSkeleton() {
  return (
    <div className="post-textarea-scrollbar min-h-[500px] max-h-[500px] overflow-y-auto pr-6 space-y-3 py-2">
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-4/5 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-3/4 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-4/5 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-3/4 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-full bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
      <div className="h-4 w-5/6 bg-accent/10 dark:bg-accent/20 rounded animate-pulse" />
    </div>
  )
}
