'use client'

import React from 'react'
import { ChatbotInput } from '@/components/ui/chatbot-input'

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
  onChatbotSend?: (prompt: string, sendMode: 'text' | 'image') => void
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
  onChatbotSend,
}: RefineSectionProps) {
  return (
    <>
      {/* AI Prompt Box */}
      <div className="relative group">
        <ChatbotInput
          value={aiPrompt}
          onChange={onPromptChange}
          mode={refinementMode}
          onModeChange={onRefinementModeChange}
          onSend={(prompt, sendMode) => {
            if (prompt.trim() && !isGenerating) {
              if (onChatbotSend) {
                // Use the new handler that directly calls the appropriate endpoint
                onChatbotSend(prompt, sendMode)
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
        />
      </div>
    </>
  )
}

