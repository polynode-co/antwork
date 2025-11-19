import React from 'react'

/**
 * Renders text with markdown-style bold formatting (**text** or *text* becomes bold)
 * and URLs styled in blue (text-blue-400 for dark mode, text-blue-500 for light mode)
 * @param text - The text to render
 * @param isDark - Whether dark theme is active
 * @returns React elements with bold formatting and blue links applied
 */
export function renderTextWithLinks(text: string, isDark: boolean): React.ReactNode {
  if (!text) return text
  
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let key = 0
  
  // Combine both patterns - prioritize bold, then URLs
  const combinedRegex = /\*\*([^*]+)\*\*|\*([^*]+)\*|(https?:\/\/[^\s]+)/g
  let match

  while ((match = combinedRegex.exec(text)) !== null) {
    // Add text before the match
    if (match.index > lastIndex) {
      const beforeText = text.substring(lastIndex, match.index)
      if (beforeText) {
        parts.push(
          React.createElement(React.Fragment, { key: `text-${key++}` }, beforeText)
        )
      }
    }
    
    // match[1] is for **text**, match[2] is for *text*, match[3] is for URL
    if (match[1] || match[2]) {
      // Bold text
      const boldContent = match[1] || match[2]
      parts.push(
        React.createElement('strong', { key: `bold-${key++}` }, boldContent)
      )
    } else if (match[3]) {
      // URL - style in blue
      const url = match[3]
      parts.push(
        React.createElement('span', 
          { 
            key: `link-${key++}`, 
            className: isDark ? 'text-blue-400' : 'text-blue-500'
          }, 
          url
        )
      )
    }
    
    lastIndex = match.index + match[0].length
  }

  // Add remaining text after the last match
  if (lastIndex < text.length) {
    const remainingText = text.substring(lastIndex)
    if (remainingText) {
      parts.push(
        React.createElement(React.Fragment, { key: `text-${key++}` }, remainingText)
      )
    }
  }

  // If no matches found, return original text
  return parts.length > 0 ? React.createElement(React.Fragment, null, ...parts) : text
}







