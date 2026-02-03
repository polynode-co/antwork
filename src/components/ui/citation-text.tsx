"use client"

import * as React from "react"

interface Citation {
  index: number
  uri: string
  displayUrl?: string
  title?: string
}

interface CitationTextProps {
  text: string
  citations?: Citation[]
  className?: string
}

/**
 * Renders text with citation markers removed (no reference list shown).
 * Example: "Some text [cite: 1] more text" -> "Some text more text"
 */
export function CitationText({ text, citations = [], className = "" }: CitationTextProps) {
  const cleanedText = React.useMemo(() => {
    const citationRegex = /\[cite:\s*\d+(?:\s+[^\]]+)?\]/gi
    return text.replace(citationRegex, '').trim()
  }, [text])

  return (
    <div className={className}>
      <p className="text-sm whitespace-pre-wrap">
        {cleanedText}
      </p>
    </div>
  )
}

