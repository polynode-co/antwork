'use client'

import React from 'react'
import { FileText } from 'lucide-react'

interface SuggestedContentBoxProps {
  content: string
  isStreaming?: boolean
}

export const SuggestedContentBox = React.memo(function SuggestedContentBox({
  content,
  isStreaming = false,
}: SuggestedContentBoxProps) {
  if (!content) return null

  return (
    <div className="mt-2 rounded-md border border-palette-orange/30 dark:border-palette-orange/40 bg-palette-orange/5 dark:bg-palette-orange/10 overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-1.5 bg-palette-orange/10 dark:bg-palette-orange/20 border-b border-palette-orange/20 dark:border-palette-orange/30">
        <FileText className="h-3 w-3 text-palette-orange dark:text-palette-orange" />
        <span className="text-xs font-medium text-palette-orange dark:text-palette-orange">
          Suggested post
        </span>
      </div>
      <div className="px-3 py-2">
        <p className={`text-sm whitespace-pre-wrap text-gray-900 dark:text-palette-cream ${isStreaming ? 'animate-pulse' : ''}`}>
          {content}
        </p>
      </div>
    </div>
  )
})
