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

  // Build the full text view with inline highlights and per-chunk buttons
  // Groups removed+added chunks together visually to show what gets substituted by what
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
        // Render grouped substitution pair - removed text with strikethrough, then added text, then buttons
        // Preserve paragraph breaks (whitespace-pre-wrap) while keeping change grouping clear
        elements.push(
          <span key={`pair-${idx}`} className="bg-amber-50 dark:bg-amber-900/20 rounded px-0.5">
            <span className="bg-red-200 dark:bg-red-900/60 text-red-700 dark:text-red-300 line-through whitespace-pre-wrap">
              {chunk.text}
            </span>
            <span className="bg-green-200 dark:bg-green-900/60 text-green-700 dark:text-green-300 whitespace-pre-wrap">
              {nextChunk.text}
            </span>
            {!isReadOnly && (
              <span className="inline-flex items-center gap-0.5 ml-0.5 align-middle flex-shrink-0 whitespace-nowrap">
                {onDiscardChunk && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onDiscardChunk(nextChunk.id)
                    }}
                    className="inline-flex items-center justify-center w-5 h-5 rounded bg-red-500 text-white transition-colors"
                    title={t('discardChange')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onAcceptChunk(nextChunk.id)
                  }}
                  className="inline-flex items-center justify-center w-5 h-5 rounded bg-green-500 text-white transition-colors"
                  title={t('acceptChange')}
                >
                  <Check className="w-3 h-3" />
                </button>
              </span>
            )}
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
          <span key={`chunk-${idx}`} className="bg-amber-50 dark:bg-amber-900/20 rounded px-0.5">
            <span className="bg-red-200 dark:bg-red-900/60 text-red-700 dark:text-red-300 line-through whitespace-pre-wrap">
              {chunk.text}
            </span>
            {!isReadOnly && (
              <span className="inline-flex items-center gap-0.5 ml-0.5 align-middle flex-shrink-0 whitespace-nowrap">
                {onDiscardChunk && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      // Discard = undo the removal (keep the original text)
                      onDiscardChunk(chunk.id)
                    }}
                    className="inline-flex items-center justify-center w-5 h-5 rounded bg-red-500 text-white transition-colors"
                    title={t('discardChange')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    // Accept = confirm the removal (delete the text)
                    onAcceptChunk(chunk.id)
                  }}
                  className="inline-flex items-center justify-center w-5 h-5 rounded bg-green-500 text-white transition-colors"
                  title={t('acceptChange')}
                >
                  <Check className="w-3 h-3" />
                </button>
              </span>
            )}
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
            <span key={`chunk-${idx}`} className="bg-amber-50 dark:bg-amber-900/20 rounded px-0.5">
              <span className="bg-green-200 dark:bg-green-900/60 text-green-700 dark:text-green-300 whitespace-pre-wrap">
                {chunk.text}
              </span>
              {!isReadOnly && (
                <span className="inline-flex items-center gap-0.5 ml-0.5 align-middle flex-shrink-0 whitespace-nowrap">
                  {onDiscardChunk && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDiscardChunk(chunk.id)
                      }}
                      className="inline-flex items-center justify-center w-5 h-5 rounded bg-red-500 text-white transition-colors"
                      title={t('discardChange')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onAcceptChunk(chunk.id)
                    }}
                    className="inline-flex items-center justify-center w-5 h-5 rounded bg-green-500 text-white transition-colors"
                    title={t('acceptChange')}
                  >
                    <Check className="w-3 h-3" />
                  </button>
                </span>
              )}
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
        <div className="flex-1 rounded-lg bg-gray-50 dark:bg-palette-dark overflow-hidden flex flex-col">
          <div className="post-textarea-scrollbar overflow-y-auto px-4 py-3 flex-1">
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
      <div className="flex-1 rounded-lg bg-gray-50 dark:bg-palette-dark overflow-hidden flex flex-col">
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
