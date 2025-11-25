'use client'

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Loader2 } from 'lucide-react'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
  isGenerating?: boolean
}

export function PostContentEditor({
  content,
  onChange,
  maxLength = 3000,
  placeholder = 'Post content...',
  isGenerating = false,
}: PostContentEditorProps) {
  return (
    <div className="border border-gray-300 bg-gray-100 rounded-lg p-4 pr-6 relative">
      <Textarea
        value={content}
        onChange={(e) => {
          const newValue = e.target.value
          if (newValue.length <= maxLength) {
            onChange(newValue)
          }
        }}
        maxLength={maxLength}
        disabled={isGenerating}
        className="post-textarea-scrollbar border-0 bg-transparent text-palette-navy text-base md:text-sm whitespace-pre-wrap resize-none min-h-[350px] max-h-[350px] overflow-y-auto p-0 pr-2 focus-visible:ring-0 disabled:opacity-50 disabled:cursor-not-allowed"
        placeholder={placeholder}
      />
      {isGenerating && (
        <div className="absolute inset-0 bg-gray-800/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-white" />
            <p className="text-white text-sm font-medium">Generating content...</p>
          </div>
        </div>
      )}
      <div className="absolute bottom-0 right-0 text-sm text-gray-600 pr-1 bg-gray-100 px-1 z-0">
        <span className={content.length > maxLength ? 'text-red-600' : ''}>
          {content.length} / {maxLength}
        </span>
      </div>
    </div>
  )
}

