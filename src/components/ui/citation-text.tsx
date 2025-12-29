"use client"

import * as React from "react"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

interface Citation {
  index: number
  uri: string
  title?: string
}

interface CitationTextProps {
  text: string
  citations?: Citation[]
  className?: string
}

/**
 * Renders text with inline citations converted to interactive numbered references
 * Example: "Some text [cite: 1] more text" -> "Some text¹ more text" with hover tooltip
 */
export function CitationText({ text, citations = [], className = "" }: CitationTextProps) {  
  // Parse text to find citation markers like [cite: 1] or [cite: 1 some text]
  const parsedContent = React.useMemo(() => {
    const parts: React.ReactNode[] = []
    const citationRegex = /\[cite:\s*(\d+)(?:\s+[^\]]+)?\]/gi
    let lastIndex = 0
    let match

    while ((match = citationRegex.exec(text)) !== null) {
      const beforeText = text.substring(lastIndex, match.index)
      if (beforeText) {
        parts.push(beforeText)
      }

      const citationIndex = parseInt(match[1], 10)
      const citation = citations.find(c => c.index === citationIndex)

      if (citation) {
        parts.push(
          <Tooltip key={`cite-${match.index}`} delayDuration={200}>
            <TooltipTrigger asChild>
              <sup className="cursor-help text-palette-orange font-semibold hover:underline ml-0.5">
                [{citationIndex}]
              </sup>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm bg-white border border-gray-200">
              <div className="space-y-1">
                {citation.title && (
                  <p className="font-medium text-sm text-gray-900">{citation.title}</p>
                )}
                <a 
                  href={citation.uri} 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline break-all"
                >
                  {citation.uri}
                </a>
              </div>
            </TooltipContent>
          </Tooltip>
        )
      } else {
        // Citation index not found in metadata, show as plain text
        parts.push(
          <sup key={`cite-${match.index}`} className="text-gray-400 ml-0.5">
            [{citationIndex}]
          </sup>
        )
      }

      lastIndex = citationRegex.lastIndex
    }

    // Add remaining text after last citation
    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex))
    }

    return parts.length > 0 ? parts : [text]
  }, [text, citations])

  // Get unique citations that were actually referenced in the text
  const referencedCitations = React.useMemo(() => {
    const citationRegex = /\[cite:\s*(\d+)(?:\s+[^\]]+)?\]/gi
    const referencedIndices = new Set<number>()
    let match
    
    while ((match = citationRegex.exec(text)) !== null) {
      referencedIndices.add(parseInt(match[1], 10))
    }
    
    return citations
      .filter(c => referencedIndices.has(c.index))
      .sort((a, b) => a.index - b.index)
  }, [text, citations])

  return (
    <TooltipProvider delayDuration={200}>
      <div className={className}>
        <p className="text-sm whitespace-pre-wrap">
          {parsedContent}
        </p>
        
        {/* Citation list at the end */}
        {referencedCitations.length > 0 && (
          <div className="mt-3 pt-3 border-t border-gray-200">
            <p className="text-xs font-semibold text-gray-500 mb-1.5">Sources:</p>
            <ol className="text-xs space-y-1">
              {referencedCitations.map((citation) => (
                <li key={citation.index} className="flex gap-1.5">
                  <span className="text-gray-500 flex-shrink-0">[{citation.index}]</span>
                  <a 
                    href={citation.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline break-all"
                  >
                    {citation.uri}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </TooltipProvider>
  )
}

