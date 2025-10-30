import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import React from "react"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Renders text with markdown-style bold formatting (*text* becomes bold)
 * @param text - The text to render
 * @returns React elements with bold formatting applied
 */
export function renderBoldText(text: string): React.ReactNode {
  if (!text) return text
  
  // Split text by *text* pattern, capturing the content
  const parts: React.ReactNode[] = []
  const regex = /\*([^*]+)\*/g
  let lastIndex = 0
  let match
  let key = 0

  while ((match = regex.exec(text)) !== null) {
    // Add text before the bold section
    if (match.index > lastIndex) {
      parts.push(
        React.createElement(React.Fragment, { key: `text-${key++}` }, text.substring(lastIndex, match.index))
      )
    }
    
    // Add the bold section
    parts.push(
      React.createElement('strong', { key: `bold-${key++}` }, match[1])
    )
    
    lastIndex = match.index + match[0].length
  }

  // Add remaining text after the last match
  if (lastIndex < text.length) {
    parts.push(
      React.createElement(React.Fragment, { key: `text-${key++}` }, text.substring(lastIndex))
    )
  }

  // If no matches found, return original text
  return parts.length > 0 ? React.createElement(React.Fragment, null, ...parts) : text
}
