'use client'

import { isStorageDownloadUrl, isGcsPublicUrl } from '@/lib/media/storage-origin'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { Building2, Loader2 } from 'lucide-react'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { SocialAccount } from '@/types/database'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'
import { getPlatformIconAsset } from '@/lib/platform-utils'

/** A LinkedIn Page found by `lookupCompany`, ready to tag. */
export interface MentionCompany {
  urn: string
  name: string
  vanityName?: string
}

export type CompanyLookupResult = { company: MentionCompany } | { message: string }

interface MentionAutocompleteProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  socialAccounts: SocialAccount[]
  onSelect: (account: SocialAccount) => void
  /**
   * Set when the post targets a LinkedIn account: looks the typed `@query`
   * (a Page URL or vanity name) up on LinkedIn so a company can be tagged.
   */
  lookupCompany?: (query: string) => Promise<CompanyLookupResult>
  onSelectCompany?: (company: MentionCompany) => void
  /** Where a mention in this copy links and where it doesn't. */
  note?: string
  /** True where the caret sits in a tag already confirmed: no suggestions there. */
  isInsideTag?: (position: number) => boolean
}

/**
 * Detects @query at cursor position in textarea text. Returns the query string or null.
 * A pasted LinkedIn Page URL counts as one query, so "@linkedin.com/company/acme" can be looked up.
 */
function detectMentionQuery(text: string, cursorPos: number): string | null {
  const before = text.slice(0, cursorPos)
  const match = before.match(/(?:^|\s)@((?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/\S*|[\w][\w.\- ]*)$/)
  return match ? match[1] : null
}

const ITEM_CLASS =
  'flex items-center gap-2.5 px-2.5 py-2 rounded-[3px] cursor-pointer data-[selected=true]:bg-band hover:bg-band'

/** Wait this long after the last keystroke before asking LinkedIn. */
const COMPANY_LOOKUP_DEBOUNCE_MS = 400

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


export function MentionAutocomplete({ textareaRef, socialAccounts, onSelect, lookupCompany, onSelectCompany, note, isInsideTag }: MentionAutocompleteProps) {
  const t = useTranslations('compose.editor.mentions')
  const [query, setQuery] = useState<string | null>(null)
  const [companyLookup, setCompanyLookup] = useState<
    { query: string; state: 'loading' } | { query: string; state: 'done'; result: CompanyLookupResult } | null
  >(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const containerRef = useRef<HTMLDivElement>(null)

  const handleKeyUpOrClick = useCallback(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    const cursorPos = textarea.selectionStart
    const detected = detectMentionQuery(textarea.value, cursorPos)

    if (detected !== null && !isInsideTag?.(cursorPos)) {
      const coords = getCaretCoordinates(textarea, cursorPos)
      setPosition(coords)
      setQuery(detected)
    } else {
      setQuery(null)
    }
  }, [textareaRef, isInsideTag])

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

  const companyQuery = lookupCompany && query !== null && query.trim().length >= 2 ? query.trim() : null
  useEffect(() => {
    if (!companyQuery || !lookupCompany) return
    let cancelled = false
    const timer = setTimeout(() => {
      setCompanyLookup({ query: companyQuery, state: 'loading' })
      lookupCompany(companyQuery)
        .then(result => { if (!cancelled) setCompanyLookup({ query: companyQuery, state: 'done', result }) })
        // error-reporting: log-only — a failed lookup only leaves the hint in place
        .catch(() => { if (!cancelled) setCompanyLookup({ query: companyQuery, state: 'done', result: { message: t('companyFailed') } }) })
    }, COMPANY_LOOKUP_DEBOUNCE_MS)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [companyQuery, lookupCompany, t])

  if (query === null) return null

  const lookup = companyLookup?.query === companyQuery ? companyLookup : null

  const lowerQuery = query.toLowerCase()
  const filtered = socialAccounts.filter(a =>
    a.accountName.toLowerCase().includes(lowerQuery) ||
    a.accountHandle?.toLowerCase().includes(lowerQuery)
  )
  // Nothing to pick and no LinkedIn Page to look up: a box holding only the
  // note read as an empty, broken menu, so it stays closed.
  if (filtered.length === 0 && !lookupCompany) return null

  // Portalled to <body>: `fixed` inside the composer's transformed ancestors
  // is relative to them, which put the list under the preview panel, off the
  // caret by the sidebar's width.
  return createPortal(
    <div
      ref={containerRef}
      className="fixed z-50"
      style={{ top: position.top + 24, left: position.left }}
    >
      <Command className="w-[300px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] overflow-hidden">
        <CommandList className="p-1">
          {!lookupCompany && !note && (
            <CommandEmpty className="px-3 py-2.5 font-sans text-[12px] text-ink-muted">
              {t('noMatch')}
            </CommandEmpty>
          )}
          {filtered.length > 0 && (
            <CommandGroup className="p-0">
              {filtered.slice(0, 8).map(account => {
                const platformIcon = getPlatformIconAsset(account.platform)
                const profileImageUrl = account.profileImageUrl
                  ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                  : null
                const isStoredInGCS = isGcsPublicUrl(account.profileImageUrl) ||
                  isStorageDownloadUrl(account.profileImageUrl ?? '')

                return (
                  <CommandItem
                    key={account.id}
                    value={account.accountName + account.accountHandle}
                    onSelect={() => {
                      onSelect(account)
                      setQuery(null)
                    }}
                    className={ITEM_CLASS}
                  >
                    {/* Profile image with platform badge */}
                    <div className="relative flex-shrink-0">
                      <Avatar className="w-7 h-7 border border-rule">
                        {profileImageUrl ? (
                          <AvatarImage
                            src={profileImageUrl}
                            alt={account.accountName}
                            className="object-cover"
                            {...(!isStoredInGCS ? { unoptimized: 'true' } : {})}
                          />
                        ) : null}
                        <AvatarFallback className="bg-band text-ink-muted text-[10px] font-medium">
                          {account.accountName.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {/* Platform badge */}
                      <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-paper border border-rule flex items-center justify-center">
                        <Image
                          src={platformIcon.src}
                          alt={account.platform}
                          width={8}
                          height={8}
                          className="object-contain"
                          unoptimized={platformIcon.unoptimized}
                        />
                      </div>
                    </div>

                    {/* Name and handle */}
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-sans text-[13px] font-semibold text-ink truncate">{account.accountName}</span>
                      {account.accountHandle && (
                        <span className="font-mono text-[10.5px] text-ink-muted truncate">@{account.accountHandle}</span>
                      )}
                    </div>

                    {/* Account type badge for LinkedIn orgs */}
                    {account.platform === 'linkedin' && account.accountType === 'organization' && (
                      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] px-1.5 py-0.5 bg-band text-ink-warm border border-rule rounded-[3px] flex-shrink-0">
                        {t('orgBadge')}
                      </span>
                    )}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          )}
          {lookupCompany && (
            <div className={cn(filtered.length > 0 && 'mt-1 pt-1 border-t border-rule')}>
              <p className="px-2.5 pt-1.5 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-ink-warm">
                {t('companyHeading')}
              </p>
              {lookup?.state === 'done' && 'company' in lookup.result ? (
                <CommandGroup className="p-0">
                  <CommandItem
                    value={`company:${lookup.result.company.urn}`}
                    onSelect={() => {
                      if (lookup.state === 'done' && 'company' in lookup.result) onSelectCompany?.(lookup.result.company)
                      setQuery(null)
                    }}
                    className={ITEM_CLASS}
                  >
                    <span className="w-7 h-7 rounded-[4px] border border-rule bg-band flex items-center justify-center flex-shrink-0">
                      <Building2 className="w-3.5 h-3.5 text-ink-soft" />
                    </span>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-sans text-[13px] font-semibold text-ink truncate">{lookup.result.company.name}</span>
                      <span className="font-mono text-[10.5px] text-ink-muted truncate">{t('companyPage')}</span>
                    </div>
                  </CommandItem>
                </CommandGroup>
              ) : (
                <div className="flex items-start gap-2 px-2.5 pb-2 font-sans text-[12px] leading-snug text-ink-muted">
                  {lookup?.state === 'loading' && <Loader2 className="w-3 h-3 mt-0.5 animate-spin flex-shrink-0" />}
                  <span>
                    {lookup?.state === 'done' && 'message' in lookup.result
                      ? lookup.result.message
                      : lookup?.state === 'loading' ? t('companyLooking') : t('companyHint')}
                  </span>
                </div>
              )}
            </div>
          )}
        </CommandList>
        {note && (
          <p className="px-3 py-2 border-t border-rule bg-band font-sans text-[11px] leading-snug text-ink-muted">
            {note}
          </p>
        )}
      </Command>
    </div>,
    document.body,
  )
}
