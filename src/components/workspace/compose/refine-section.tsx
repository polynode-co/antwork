'use client'

import React from 'react'
import { Send, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

interface RefineSectionProps {
  postId: string
  content: string
  mediaUrls: string[]
  refinementMode: 'text' | 'image'
  aiPrompt: string
  isGenerating: boolean
  onRefinementModeChange: (mode: 'text' | 'image') => void
  onPromptChange: (prompt: string) => void
  onPromptSubmit: () => void
  selectedImageForRefinement?: { original: string, refined?: string }
  onImageSelectForRefinement?: (imageUrl: string) => void
  mode?: 'compose' | 'review' // Add mode prop to control visibility
}

export function RefineSection({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  postId: _postId,
  content,
  mediaUrls,
  refinementMode,
  aiPrompt,
  isGenerating,
  onRefinementModeChange,
  onPromptChange,
  onPromptSubmit,
  selectedImageForRefinement,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onImageSelectForRefinement: _onImageSelectForRefinement,
  mode = 'review',
}: RefineSectionProps) {
  const hasImages = mediaUrls.some(url => {
    const urlLower = url.toLowerCase()
    return urlLower.includes('.jpg') || urlLower.includes('.jpeg') || urlLower.includes('.png') || urlLower.includes('.webp') || urlLower.includes('image')
  })

  // Show refine buttons in compose mode always, or in review mode when there's content
  const shouldShowRefineButtons = mode === 'compose' || content.trim()

  return (
    <>
      {/* Refine Section */}
      {shouldShowRefineButtons && (
        <div className="flex items-center gap-2 text-xs text-gray-600">
          <span className="font-medium">Refine:</span>
          <div className="flex gap-1">
            <button
              onClick={() => onRefinementModeChange('text')}
              className={cn(
                "px-2.5 py-1 rounded-md transition-colors",
                refinementMode === 'text'
                  ? "bg-purple-100 text-purple-700 font-medium"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              )}
              disabled={isGenerating}
            >
              Text
            </button>
            {hasImages && (
              <button
                onClick={() => onRefinementModeChange('image')}
                className={cn(
                  "px-2.5 py-1 rounded-md transition-colors",
                  refinementMode === 'image'
                    ? "bg-purple-100 text-purple-700 font-medium"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                )}
                disabled={isGenerating}
              >
                Image
              </button>
            )}
          </div>
        </div>
      )}

      {/* AI Prompt Box */}
      <div className="relative group">
        {/* Block overlay when in image refinement mode and no image is selected */}
        {refinementMode === 'image' && !selectedImageForRefinement?.original && (
          <div className="absolute inset-0 bg-white/90 backdrop-blur-sm rounded-lg z-10 flex items-center justify-center border-2 border-gray-200">
            <div className="text-sm text-gray-600 font-medium">
              Click an image above to select it for refinement
            </div>
          </div>
        )}
        <Textarea
          placeholder="Enter a prompt to refine or regenerate this post content..."
          value={aiPrompt}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              if (aiPrompt.trim() && !isGenerating) {
                onPromptSubmit()
              }
            }
          }}
          className="min-h-[100px] resize-none border-2 border-gray-200 pr-14 bg-gray-100 focus:bg-gray-50 focus:border-palette-gold/60 rounded-xl shadow-md hover:shadow-lg focus:shadow-xl transition-all duration-300 placeholder:text-gray-400 text-gray-900 focus:ring-4 focus:ring-palette-gold/15"
          disabled={isGenerating || (refinementMode === 'image' && !selectedImageForRefinement?.original)}
        />
        <Button
          onClick={onPromptSubmit}
          disabled={!aiPrompt.trim() || isGenerating || (refinementMode === 'image' && !selectedImageForRefinement)}
          className="absolute right-3 bottom-3 h-10 w-10 rounded-full bg-gradient-to-br from-palette-gold via-palette-gold to-amber-600 hover:from-palette-gold/95 text-white border-0 p-0 flex items-center justify-center shadow-lg hover:shadow-xl disabled:opacity-50"
        >
          {isGenerating ? (
            <Loader2 className="h-4 w-4 animate-spin text-white" />
          ) : (
            <Send className="h-4 w-4 text-white" />
          )}
        </Button>
      </div>
    </>
  )
}

