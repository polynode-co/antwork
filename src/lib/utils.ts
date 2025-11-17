import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import React from "react"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Renders text with markdown-style bold formatting (**text** or *text* becomes bold)
 * and URLs styled in blue (text-blue-600)
 * @param text - The text to render
 * @returns React elements with bold formatting and blue links applied
 */
export function renderBoldText(text: string): React.ReactNode {
  if (!text) return text
  
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let key = 0
  
  // Combine both patterns - prioritize bold, then URLs
  // Matches: **text**, *text*, or https?://...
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
            className: 'text-blue-600 hover:text-blue-700 underline'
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
