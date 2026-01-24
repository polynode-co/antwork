'use client'

import React from 'react'
import { ChatbotInput } from '@/components/ui/chatbot-input'
import { useWorkspace } from '@/contexts/workspace-context'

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
  onImageDeselectForRefinement?: () => void
  mode?: 'compose' | 'review' // Add mode prop to control visibility
  onChatbotSend?: (prompt: string, sendMode: 'text' | 'image') => void
}

/* eslint-disable @typescript-eslint/no-unused-vars */
export function RefineSection({
  postId: _postId,
  content: _content,
  mediaUrls: _mediaUrls,
  refinementMode,
  aiPrompt,
  isGenerating,
  onRefinementModeChange,
  onPromptChange,
  onPromptSubmit,
  selectedImageForRefinement: _selectedImageForRefinement,
  onImageSelectForRefinement: _onImageSelectForRefinement,
  onImageDeselectForRefinement: _onImageDeselectForRefinement,
  mode: _mode,
  onChatbotSend,
}: RefineSectionProps) {
  const { currentWorkspace } = useWorkspace()
  
  // Check if brand search (datastore) is active for this workspace
  const isBrandSearchEnabled = currentWorkspace?.searchConfig?.status === 'active'
  
  return (
    <>
      {/* AI Prompt Box */}
      <div className="relative group">
        <ChatbotInput
          value={aiPrompt}
          onChange={onPromptChange}
          onSend={(prompt) => {
            if (prompt.trim() && !isGenerating) {
              if (onChatbotSend) {
                // Use the new handler that directly calls the appropriate endpoint
                onChatbotSend(prompt, refinementMode)
              } else {
                // Fallback to old behavior
                onPromptChange(prompt)
                setTimeout(() => {
                  onPromptSubmit()
                }, 0)
              }
            }
          }}
          isGenerating={isGenerating}
          disabled={isGenerating}
          isBrandSearchEnabled={isBrandSearchEnabled}
        />
      </div>
    </>
  )
}
/* eslint-enable @typescript-eslint/no-unused-vars */

