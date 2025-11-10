import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import React from "react"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Renders text with markdown-style bold formatting (**text** or *text* becomes bold)
 * @param text - The text to render
 * @returns React elements with bold formatting applied
 */
export function renderBoldText(text: string): React.ReactNode {
  if (!text) return text
  
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let key = 0
  
  // First, handle double asterisks **text** (standard markdown bold)
  // Then handle single asterisks *text* (alternative format)
  // Use a regex that matches both patterns, prioritizing double asterisks
  const regex = /\*\*([^*]+)\*\*|\*([^*]+)\*/g
  let match

  while ((match = regex.exec(text)) !== null) {
    // Add text before the bold section
    if (match.index > lastIndex) {
      // Recursively process any remaining bold patterns in the text before this match
      const beforeText = text.substring(lastIndex, match.index)
      if (beforeText) {
        parts.push(
          React.createElement(React.Fragment, { key: `text-${key++}` }, beforeText)
        )
      }
    }
    
    // match[1] is for **text**, match[2] is for *text*
    const boldContent = match[1] || match[2]
    
    // Add the bold section
    parts.push(
      React.createElement('strong', { key: `bold-${key++}` }, boldContent)
    )
    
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
