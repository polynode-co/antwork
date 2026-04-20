'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { SocialAccount } from '@/types/database'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'

interface MentionAutocompleteProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  socialAccounts: SocialAccount[]
  onSelect: (account: SocialAccount) => void
}

/** Detects @query at cursor position in textarea text. Returns the query string or null. */
function detectMentionQuery(text: string, cursorPos: number): string | null {
  const before = text.slice(0, cursorPos)
  const match = before.match(/@([\w][\w. ]*)$/)
  return match ? match[1] : null
}

/** Get cursor pixel coordinates in a textarea using a mirror div. */
function getCaretCoordinates(textarea: HTMLTextAreaElement, position: number): { top: number; left: number } {
  const mirror = document.createElement('div')
  const computed = getComputedStyle(textarea)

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

const getPlatformIcon = (platform: string): { src: string; invert?: boolean; unoptimized?: boolean } => {
  switch (platform) {
    case 'linkedin':
      return { src: '/linkedin-logo.svg' }
    case 'x':
      return { src: '/x-logo.svg', invert: true }
    case 'facebook':
      return { src: '/facebook-logo.svg' }
    case 'threads':
      return { src: '/threads-white-icon.webp', unoptimized: true }
    case 'youtube':
      return { src: '/youtube-logo.svg' }
    case 'instagram':
      return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok':
      return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest':
      return { src: '/pinterest-logo.svg' }
    default:
      return { src: '' }
  }
}

export function MentionAutocomplete({ textareaRef, socialAccounts, onSelect }: MentionAutocompleteProps) {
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

  useEffect(() => {
    if (query === null) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuery(null)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [query])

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
  const filtered = socialAccounts.filter(a =>
    a.accountName.toLowerCase().includes(lowerQuery) ||
    a.accountHandle?.toLowerCase().includes(lowerQuery)
  )

  return (
    <div
      ref={containerRef}
      className="fixed z-50"
      style={{ top: position.top + 24, left: position.left }}
    >
      <Command className="w-[300px] border border-[#222222] bg-[#0A0A0A] shadow-xl rounded-lg overflow-hidden">
        <CommandList>
          <CommandEmpty className="py-3 px-4 text-xs text-[#555555]">
            No connected accounts match
          </CommandEmpty>
          {filtered.length > 0 && (
            <CommandGroup>
              {filtered.slice(0, 8).map(account => {
                const platformIcon = getPlatformIcon(account.platform)
                const profileImageUrl = account.profileImageUrl
                  ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                  : null
                const isStoredInGCS = account.profileImageUrl?.includes('storage.googleapis.com') ||
                  account.profileImageUrl?.includes('firebasestorage.googleapis.com')

                return (
                  <CommandItem
                    key={account.id}
                    value={account.accountName + account.accountHandle}
                    onSelect={() => {
                      onSelect(account)
                      setQuery(null)
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 cursor-pointer text-white hover:bg-[#1a1a1a]"
                  >
                    {/* Profile image with platform badge */}
                    <div className="relative flex-shrink-0">
                      <Avatar className="w-7 h-7 border border-[#2a2a2a]">
                        {profileImageUrl ? (
                          <AvatarImage
                            src={profileImageUrl}
                            alt={account.accountName}
                            className="object-cover"
                            {...(!isStoredInGCS ? { unoptimized: 'true' } : {})}
                          />
                        ) : null}
                        <AvatarFallback className="bg-[#1a1a1a] text-[#6B7280] text-[10px] font-medium">
                          {account.accountName.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {/* Platform badge */}
                      <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0A0A0A] border border-[#2a2a2a] flex items-center justify-center">
                        <Image
                          src={platformIcon.src}
                          alt={account.platform}
                          width={8}
                          height={8}
                          className={cn(
                            'object-contain',
                            platformIcon.invert && 'brightness-0 invert',
                          )}
                          unoptimized={platformIcon.unoptimized}
                        />
                      </div>
                    </div>

                    {/* Name and handle */}
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-sm font-medium truncate">{account.accountName}</span>
                      {account.accountHandle && (
                        <span className="text-[11px] text-[#555555] truncate">@{account.accountHandle}</span>
                      )}
                    </div>

                    {/* Account type badge for LinkedIn orgs */}
                    {account.accountType === 'organization' && (
                      <span className="text-[9px] px-1.5 py-0.5 bg-[#1a1a1a] text-[#6B7280] border border-[#2a2a2a] rounded flex-shrink-0">
                        org
                      </span>
                    )}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </div>
  )
}
