"use client"

import * as React from "react"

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
 * Renders text with citation markers removed, showing only source URLs at the end
 * Example: "Some text [cite: 1] more text" -> "Some text more text" with source URLs listed below
 */
export function CitationText({ text, citations = [], className = "" }: CitationTextProps) {
  // #region agent log
  React.useEffect(() => {
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'citation-text.tsx:27',message:'CitationText rendered',data:{textLength:text.length,textSnippet:text.substring(0,200),citationCount:citations.length,citations:citations},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'B,E'})}).catch(()=>{});
  }, [text, citations]);
  // #endregion
  // Strip citation markers from text - remove inline citations, keep only source URLs at the end
  const cleanedText = React.useMemo(() => {
    // Remove all citation markers like [cite: 1] or [cite: 1 some text]
    const citationRegex = /\[cite:\s*\d+(?:\s+[^\]]+)?\]/gi
    return text.replace(citationRegex, '').trim()
  }, [text])

  // Get all citations that were referenced in the original text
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
    <div className={className}>
      <p className="text-sm whitespace-pre-wrap">
        {cleanedText}
      </p>
      
      {/* Source URLs list at the end */}
      {referencedCitations.length > 0 && (
        <div className="mt-3 pt-3 border-t border-gray-200">
          <p className="text-xs font-semibold text-gray-500 mb-1.5">Sources:</p>
          <ul className="text-xs space-y-1">
            {referencedCitations.map((citation) => (
              <li key={citation.index}>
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
          </ul>
        </div>
      )}
    </div>
  )
}

