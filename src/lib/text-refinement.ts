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








