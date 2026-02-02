// Text refinement service for handling chunk suggestions and diff generation

export type TextChunkType = 'unchanged' | 'added' | 'removed'

export interface TextChunk {
  type: TextChunkType
  text: string
  id: string
  accepted?: boolean
}

export interface TextSuggestions {
  original: string
  refined: string
  chunks: TextChunk[]
  platformKey?: string
  // Context for platform optimization mode
  platformOptimizationContext?: {
    isPlatformOptimized: boolean
    activePlatformTab: string
  }
}

// Helper function to add spacing between chunks if needed
// Preserves paragraph breaks (newlines) and adds spaces after punctuation
function addSpacingBetweenChunks(prevText: string, nextText: string): string {
  // If either text is empty, no spacing needed
  if (!prevText || !nextText) return ''
  
  // If prevText ends with newline or nextText starts with newline, no space needed
  if (prevText.endsWith('\n') || nextText.startsWith('\n')) return ''
  
  // If prevText ends with punctuation followed by space, no additional space needed
  if (/[.!?]\s$/.test(prevText)) return ''
  
  // If prevText ends with punctuation (no space), add space
  if (/[.!?,:;]$/.test(prevText)) return ' '
  
  // If prevText doesn't end with space and nextText doesn't start with space, add space
  if (!prevText.endsWith(' ') && !nextText.startsWith(' ')) {
    return ' '
  }
  
  return ''
}

/**
 * Creates a diff between original and refined text, splitting into chunks
 * with type information (unchanged, added, removed)
 */
export function createTextDiff(original: string, refined: string): TextChunk[] {
  const chunks: TextChunk[] = []
  let chunkId = 0
  
  // Split into sentences while preserving delimiters (spaces, newlines, punctuation)
  const sentenceRegex = /([.!?][\s\n]*|\n+)/g
  
  const splitWithDelimiters = (text: string): Array<{ content: string; delimiter: string }> => {
    const parts: Array<{ content: string; delimiter: string }> = []
    let lastIndex = 0
    let match
    
    sentenceRegex.lastIndex = 0
    
    while ((match = sentenceRegex.exec(text)) !== null) {
      const content = text.substring(lastIndex, match.index)
      const delimiter = match[0]
      
      if (content || delimiter) {
        parts.push({ content, delimiter })
      }
      lastIndex = sentenceRegex.lastIndex
    }
    
    if (lastIndex < text.length) {
      parts.push({ content: text.substring(lastIndex), delimiter: '' })
    }
    
    return parts
  }
  
  const originalParts = splitWithDelimiters(original)
  const refinedParts = splitWithDelimiters(refined)
  
  // Create maps for faster lookup
  const origMap = new Map<string, number[]>()
  originalParts.forEach((part, idx) => {
    const normalized = part.content.trim().toLowerCase()
    if (normalized && !origMap.has(normalized)) {
      origMap.set(normalized, [])
    }
    if (normalized) {
      origMap.get(normalized)!.push(idx)
    }
  })
  
  let origIdx = 0
  let refIdx = 0
  
  while (origIdx < originalParts.length || refIdx < refinedParts.length) {
    const origPart = origIdx < originalParts.length ? originalParts[origIdx] : null
    const refPart = refIdx < refinedParts.length ? refinedParts[refIdx] : null
    
    if (!origPart && refPart) {
      // Only in refined - added
      chunks.push({ 
        type: 'added', 
        text: refPart.content + refPart.delimiter, 
        id: `chunk-${chunkId++}` 
      })
      refIdx++
    } else if (origPart && !refPart) {
      // Only in original - removed
      chunks.push({ 
        type: 'removed', 
        text: origPart.content + origPart.delimiter, 
        id: `chunk-${chunkId++}` 
      })
      origIdx++
    } else if (origPart && refPart) {
      const origNormalized = origPart.content.trim().toLowerCase()
      const refNormalized = refPart.content.trim().toLowerCase()
      
      if (origNormalized === refNormalized) {
        // Same content - unchanged
        chunks.push({ 
          type: 'unchanged', 
          text: origPart.content + origPart.delimiter, 
          id: `chunk-${chunkId++}` 
        })
        origIdx++
        refIdx++
      } else {
        // Different - check if refPart appears later in original
        const possibleMatches = origMap.get(refNormalized) || []
        const matchIdx = possibleMatches.find(idx => idx > origIdx)
        
        if (matchIdx !== undefined) {
          // Refined part appears later - mark original as removed, refined as added
          chunks.push({ 
            type: 'removed', 
            text: origPart.content + origPart.delimiter, 
            id: `chunk-${chunkId++}` 
          })
          chunks.push({ 
            type: 'added', 
            text: refPart.content + refPart.delimiter, 
            id: `chunk-${chunkId++}` 
          })
          origIdx++
          refIdx++
        } else {
          // No match - mark both as changed
          chunks.push({ 
            type: 'removed', 
            text: origPart.content + origPart.delimiter, 
            id: `chunk-${chunkId++}` 
          })
          chunks.push({ 
            type: 'added', 
            text: refPart.content + refPart.delimiter, 
            id: `chunk-${chunkId++}` 
          })
          origIdx++
          refIdx++
        }
      }
    }
  }
  
  // Merge adjacent chunks of the same type
  const merged: TextChunk[] = []
  for (let i = 0; i < chunks.length; i++) {
    const current = chunks[i]
    const last = merged[merged.length - 1]
    
    if (last && last.type === current.type) {
      const spacing = addSpacingBetweenChunks(last.text, current.text)
      last.text = last.text + spacing + current.text
    } else {
      merged.push({ ...current })
    }
  }
  
  return merged
}

/**
 * Consolidates adjacent unchanged chunks
 */
export function consolidateChunks(chunks: TextChunk[]): TextChunk[] {
  const consolidated: TextChunk[] = []
  
  for (let i = 0; i < chunks.length; i++) {
    const current = chunks[i]
    const last = consolidated[consolidated.length - 1]
    
    if (last && last.type === 'unchanged' && current.type === 'unchanged') {
      const spacing = addSpacingBetweenChunks(last.text, current.text)
      last.text = last.text + spacing + current.text
    } else {
      consolidated.push({ ...current })
    }
  }
  
  return consolidated
}

/**
 * Rebuilds text from chunks, excluding removed chunks and including accepted added chunks
 */
export function rebuildTextFromChunks(chunks: TextChunk[]): string {
  return chunks
    .filter(chunk => chunk.type !== 'removed')
    .map(chunk => chunk.text)
    .join('')
}

/**
 * Checks if there are pending (unaccepted) changes in suggestions
 * This includes both additions (not yet accepted) AND removals (not yet accepted)
 */
export function hasPendingChanges(suggestions: TextSuggestions | undefined): boolean {
  if (!suggestions) return false
  return suggestions.chunks.some(c =>
    (c.type === 'added' && c.accepted !== true) ||
    (c.type === 'removed' && c.accepted !== true)
  )
}








