'use client'

import React from 'react'
import { Textarea } from '@/components/ui/textarea'

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  maxLength?: number
  placeholder?: string
}

export function PostContentEditor({
  content,
  onChange,
  maxLength = 3000,
  placeholder = 'Post content...',
}: PostContentEditorProps) {
  return (
    <div className="border border-gray-300 bg-gray-100 rounded-lg p-4 pr-0 relative">
      <Textarea
        value={content}
        onChange={(e) => {
          const newValue = e.target.value
          if (newValue.length <= maxLength) {
            onChange(newValue)
          }
        }}
        maxLength={maxLength}
        className="post-textarea-scrollbar border-0 bg-transparent text-palette-navy text-base md:text-sm whitespace-pre-wrap resize-none min-h-[350px] max-h-[350px] overflow-y-auto p-0 pr-6 focus-visible:ring-0"
        placeholder={placeholder}
      />
      <div className="absolute bottom-0 right-0 text-sm text-gray-600 pr-1 bg-gray-100 px-1">
        <span className={content.length > maxLength ? 'text-red-600' : ''}>
          {content.length} / {maxLength}
        </span>
      </div>
    </div>
  )
}

