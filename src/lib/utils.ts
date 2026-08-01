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

/**
 * Check if a post can be edited. Published posts can't be edited — the content is
 * already out on the platform and we can't retroactively rewrite it.
 */
export function canEditOrDeletePost(post: { status: string; platformStatus?: Record<string, unknown> }): boolean {
  // Published posts cannot be edited
  if (post.status === 'published') {
    return false
  }

  // Failed posts CAN be edited (to fix and retry)
  if (post.status === 'failed') {
    return true
  }

  // Draft and scheduled posts can be edited
  if (post.status === 'draft' || post.status === 'scheduled') {
    // But if any platform has already published, the content is partially live.
    if (post.platformStatus) {
      const platformStatuses = Object.values(post.platformStatus)
      const hasPublished = platformStatuses.some(status =>
        status === 'success' ||
        (typeof status === 'object' && status !== null && 'status' in status && status.status === 'success')
      )
      return !hasPublished
    }
    return true
  }

  return false
}

/**
 * Check if a post can be deleted. Any status is deletable — published posts get
 * soft-deleted (analytics preserved) and may be removed from the platform via
 * the delete confirmation dialog.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function canDeletePost(_post: { status: string }): boolean {
  return true
}

/**
 * Two-letter initials from a display name, e.g. "Ada Lovelace" -> "AL".
 * Was copy-pasted into four components with identical behaviour.
 */
export function getInitials(name: string): string {
  return name
    .split(' ')
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

/** Resolve after `ms`. Used by the platform fetchers for backoff between retries. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
