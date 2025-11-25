'use client'

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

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
    <div className={cn(
      "border border-gray-300 rounded-lg p-4 pr-6 relative",
      isGenerating ? "bg-gray-200" : "bg-gray-100"
    )}>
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
        className={cn(
          "post-textarea-scrollbar border-0 bg-transparent text-base md:text-sm whitespace-pre-wrap resize-none min-h-[350px] max-h-[350px] overflow-y-auto p-0 pr-2 focus-visible:ring-0 disabled:cursor-not-allowed",
          isGenerating ? "text-gray-400" : "text-palette-navy"
        )}
        placeholder={placeholder}
      />
      {isGenerating && (
        <div className="absolute inset-0 bg-gray-200/80 backdrop-blur-sm rounded-lg flex items-center justify-center z-10">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-gray-600" />
            <p className="text-gray-600 text-sm font-medium">Generating content...</p>
          </div>
        </div>
      )}
      <div className={cn(
        "absolute bottom-0 right-0 text-sm pr-1 px-1 z-0",
        isGenerating ? "text-gray-600 bg-gray-200" : "text-gray-600 bg-gray-100"
      )}>
        <span className={content.length > maxLength ? 'text-red-600' : ''}>
          {content.length} / {maxLength}
        </span>
      </div>
    </div>
  )
}

