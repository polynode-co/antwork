'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { WorkspaceContact } from '@/types/database'
import { Plus } from 'lucide-react'
import Image from 'next/image'

interface MentionAutocompleteProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  contacts: WorkspaceContact[]
  onSelect: (contact: WorkspaceContact, query: string) => void
  onAddNew: (query: string) => void
}

/** Detects @query at cursor position in textarea text. Returns the query string or null. */
function detectMentionQuery(text: string, cursorPos: number): string | null {
  const before = text.slice(0, cursorPos)
  // Match @ followed by word chars/spaces/dots at end of text before cursor
  const match = before.match(/@([\w][\w. ]*)$/)
  return match ? match[1] : null
}

/** Get cursor pixel coordinates in a textarea using a mirror div. */
function getCaretCoordinates(textarea: HTMLTextAreaElement, position: number): { top: number; left: number } {
  const mirror = document.createElement('div')
  const computed = getComputedStyle(textarea)

  // Copy textarea styles to mirror
  const properties = [
    'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
    'wordSpacing', 'textIndent', 'paddingTop', 'paddingRight', 'paddingBottom',
    'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
    'borderLeftWidth', 'whiteSpace', 'wordWrap', 'overflowWrap',
  ] as const

  mirror.style.position = 'absolute'
  mirror.style.visibility = 'hidden'
  mirror.style.overflow = 'hidden'
  mirror.style.width = computed.width

  for (const prop of properties) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(mirror.style as any)[prop] = (computed as any)[prop]
  }

  document.body.appendChild(mirror)

  const textBefore = textarea.value.substring(0, position)
  const textNode = document.createTextNode(textBefore)
  mirror.appendChild(textNode)

  const span = document.createElement('span')
  span.textContent = '|'
  mirror.appendChild(span)

  const rect = textarea.getBoundingClientRect()
  const spanRect = span.getBoundingClientRect()
  const mirrorRect = mirror.getBoundingClientRect()

  document.body.removeChild(mirror)

  return {
    top: rect.top + (spanRect.top - mirrorRect.top) - textarea.scrollTop,
    left: rect.left + (spanRect.left - mirrorRect.left),
  }
}

const PLATFORM_LOGOS: Record<string, string> = {
  x: '/images/logos/x.svg',
  linkedin: '/images/logos/linkedin.svg',
  instagram: '/images/logos/instagram.svg',
  facebook: '/images/logos/facebook.svg',
  threads: '/images/logos/threads.svg',
  tiktok: '/images/logos/tiktok.svg',
  youtube: '/images/logos/youtube.svg',
  pinterest: '/images/logos/pinterest.svg',
}

const INVERT_PLATFORMS = new Set(['x', 'tiktok', 'threads'])

export function MentionAutocomplete({ textareaRef, contacts, onSelect, onAddNew }: MentionAutocompleteProps) {
  const [query, setQuery] = useState<string | null>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  const handleKeyUpOrClick = useCallback(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    const cursorPos = textarea.selectionStart
    const detected = detectMentionQuery(textarea.value, cursorPos)

    if (detected !== null) {
      const coords = getCaretCoordinates(textarea, cursorPos)
      setPosition(coords)
      setQuery(detected)
    } else {
      setQuery(null)
    }
  }, [textareaRef])

  // Listen to textarea events
  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    textarea.addEventListener('keyup', handleKeyUpOrClick)
    textarea.addEventListener('click', handleKeyUpOrClick)

    return () => {
      textarea.removeEventListener('keyup', handleKeyUpOrClick)
      textarea.removeEventListener('click', handleKeyUpOrClick)
    }
  }, [textareaRef, handleKeyUpOrClick])

  // Close on Escape
  useEffect(() => {
    if (query === null) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuery(null)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [query])

  // Close on click outside
  useEffect(() => {
    if (query === null) return

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setQuery(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [query])

  if (query === null) return null

  const lowerQuery = query.toLowerCase()
  const filtered = contacts.filter(c =>
    c.displayName.toLowerCase().includes(lowerQuery) ||
    Object.values(c.handles).some(h => h.username.toLowerCase().includes(lowerQuery))
  )

  return (
    <div
      ref={containerRef}
      className="fixed z-50"
      style={{ top: position.top + 24, left: position.left }}
    >
      <Command className="w-[280px] border border-[#222222] bg-[#0A0A0A] shadow-xl rounded-lg overflow-hidden">
        <CommandList>
          <CommandEmpty className="py-3 px-4 text-xs text-[#555555]">
            No contacts found
          </CommandEmpty>
          {filtered.length > 0 && (
            <CommandGroup>
              {filtered.slice(0, 8).map(contact => (
                <CommandItem
                  key={contact.id}
                  value={contact.displayName}
                  onSelect={() => {
                    onSelect(contact, query)
                    setQuery(null)
                  }}
                  className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer text-white hover:bg-[#1a1a1a]"
                >
                  <span className="text-sm font-medium truncate">{contact.displayName}</span>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {Object.keys(contact.handles).map(platform => {
                      const logo = PLATFORM_LOGOS[platform]
                      if (!logo) return null
                      return (
                        <Image
                          key={platform}
                          src={logo}
                          alt={platform}
                          width={14}
                          height={14}
                          className={INVERT_PLATFORMS.has(platform) ? 'invert' : ''}
                        />
                      )
                    })}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {query.length > 0 && (
            <CommandGroup>
              <CommandItem
                value={`add-${query}`}
                onSelect={() => {
                  onAddNew(query)
                  setQuery(null)
                }}
                className="flex items-center gap-2 px-3 py-2 cursor-pointer text-[#FF6D1F] hover:bg-[#1a1a1a]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="text-xs font-medium">Add &quot;@{query}&quot; as contact</span>
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </div>
  )
}
