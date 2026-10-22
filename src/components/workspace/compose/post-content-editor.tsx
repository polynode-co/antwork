'use client'

import React from 'react'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SocialAccount, UserTag } from '@/types/database'
import { plainTextHardCap } from '@/lib/platforms/common/text-validations'
import { MentionAutocomplete, type CompanyLookupResult, type MentionCompany } from './mention-autocomplete'
import { useAuth } from '@/components/auth/auth-context'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getImageUrl } from '@/lib/image-utils'

const getMentionPlatformIcon = (platform: string): { src: string; invert?: boolean; unoptimized?: boolean } => {
  switch (platform) {
    case 'linkedin': return { src: '/linkedin-logo.svg' }
    case 'x': return { src: '/x-logo.svg', invert: true }
    case 'facebook': return { src: '/facebook-logo.svg' }
    case 'threads': return { src: '/threads-white-icon.webp', unoptimized: true }
    case 'youtube': return { src: '/youtube-logo.svg' }
    case 'instagram': return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok': return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest': return { src: '/pinterest-logo.svg' }
    default: return { src: '' }
  }
}

const DEFAULT_TEXT_LIMIT = 3000

interface PostContentEditorProps {
  content: string
  onChange: (value: string) => void
  isReadOnly?: boolean
  /** Account IDs the post targets. Used to derive the character limit. */
  selectedPlatforms?: string[]
  socialAccounts?: SocialAccount[]
  /** Needed to look LinkedIn companies up for tagging. */
  workspaceId?: string
  // Mention autocomplete
  onUserTagsChange?: (tags: UserTag[]) => void
  userTags?: UserTag[]
}

/**
 * The post copy editor: textarea, @-mention autocomplete and mention chips.
 *
 * Posts are single-account (one `accountId` + `platform`), so there is one body
 * of text. The per-platform tab strip that used to live here was removed — it
 * let users type variants into `platformTexts`, but the save path only ever
 * sent `content.text`, so those variants were silently discarded.
 */
export function PostContentEditor({
  content,
  onChange,
  isReadOnly = false,
  selectedPlatforms = [],
  socialAccounts = [],
  workspaceId,
  onUserTagsChange,
  userTags = [],
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  // Hard cap: the most restrictive limit across the targeted accounts that
  // count plain characters. X is left out — it counts by weight (a link costs
  // 23), so a 280-char cap truncated posts X accepts; the validation bar
  // enforces its limit instead.
  const maxLength = React.useMemo(() => {
    const platforms = selectedPlatforms
      .map(id => socialAccounts.find(acc => acc.id === id))
      .filter((acc): acc is SocialAccount => acc !== undefined)
      .map(acc => acc.platform.toLowerCase())

    return plainTextHardCap(platforms, DEFAULT_TEXT_LIMIT)
  }, [selectedPlatforms, socialAccounts])

  // Companies are looked up with a LinkedIn account the post targets; no
  // LinkedIn target, no company tagging.
  const { user } = useAuth()
  const linkedInAccountId = React.useMemo(
    () => selectedPlatforms.find(id => socialAccounts.find(acc => acc.id === id)?.platform === 'linkedin'),
    [selectedPlatforms, socialAccounts],
  )
  const lookupCompany = React.useMemo(() => {
    if (!user || !workspaceId || !linkedInAccountId || !onUserTagsChange) return undefined
    return async (query: string): Promise<CompanyLookupResult> => {
      const token = await user.getIdToken()
      const params = new URLSearchParams({ workspaceId, accountId: linkedInAccountId, q: query })
      const response = await fetch(`/api/socials/linkedin/companies?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      // error-reporting: log-only — a non-JSON error body falls back to the generic message
      const body = (await response.json().catch(() => ({}))) as { company?: MentionCompany; message?: string }
      if (response.ok && body.company) return { company: body.company }
      return { message: body.message || t('mentions.companyFailed') }
    }
  }, [user, workspaceId, linkedInAccountId, onUserTagsChange, t])

  /** Replace the `@query` before the cursor with `@name `. */
  const insertMention = (name: string) => {
    const textarea = textareaRef.current
    if (!textarea) return
    const cursorPos = textarea.selectionStart
    const text = textarea.value
    const beforeAt = text.lastIndexOf('@', cursorPos - 1)
    if (beforeAt === -1) return
    onChange(text.slice(0, beforeAt) + '@' + name + ' ' + text.slice(cursorPos))
    // Restore focus and cursor
    setTimeout(() => {
      const newCursorPos = beforeAt + 1 + name.length + 1
      textarea.focus()
      textarea.setSelectionRange(newCursorPos, newCursorPos)
    }, 0)
  }

  // Auto-resize textarea to fit content
  const autoResize = React.useCallback(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${textarea.scrollHeight}px`
    }
  }, [])

  React.useEffect(() => {
    autoResize()
  }, [content, autoResize])

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "transition-colors duration-200 relative overflow-visible flex flex-col",
          "bg-paper"
        )}
        style={{ minHeight: '180px' }}
      >
        <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex flex-col">
          {/* Mention chips bar */}
          {userTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-2">
              {userTags.map((tag, i) => {
                const account = socialAccounts.find(a =>
                  (a.accountHandle === tag.username || a.accountName === tag.username) && a.platform === tag.platform
                )
                const icon = getMentionPlatformIcon(tag.platform || '')
                const profileUrl = account?.profileImageUrl
                  ? getImageUrl(account.profileImageUrl) || account.profileImageUrl
                  : null
                const isGCS = account?.profileImageUrl?.includes('storage.googleapis.com') ||
                  account?.profileImageUrl?.includes('firebasestorage.googleapis.com')
                return (
                  <span
                    key={`${tag.username}-${i}`}
                    className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-[#1a1a1a] border border-[#2a2a2a] text-xs font-medium text-white"
                  >
                    <span className="relative flex-shrink-0">
                      <Avatar className="w-4 h-4 border border-[#2a2a2a]">
                        {profileUrl ? (
                          <AvatarImage
                            src={profileUrl}
                            alt={tag.username}
                            className="object-cover"
                            {...(!isGCS ? { unoptimized: 'true' } : {})}
                          />
                        ) : null}
                        <AvatarFallback className="bg-[#222] text-[#6B7280] text-[7px]">
                          {tag.username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {icon.src && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#0A0A0A] border border-[#2a2a2a] flex items-center justify-center">
                          <Image
                            src={icon.src}
                            alt={tag.platform || ''}
                            width={6}
                            height={6}
                            className={cn('object-contain', icon.invert && 'brightness-0 invert')}
                            unoptimized={icon.unoptimized}
                          />
                        </span>
                      )}
                    </span>
                    @{tag.username}
                    <button
                      type="button"
                      onClick={() => onUserTagsChange?.(userTags.filter((_, idx) => idx !== i))}
                      className="ml-0.5 text-[#555] hover:text-white transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => onChange(e.target.value)}
            maxLength={maxLength}
            disabled={isReadOnly}
            className={cn(
              "border-0 bg-transparent whitespace-pre-wrap overflow-hidden pt-0 pl-0 pr-3 pb-4 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full ",
              "text-base leading-relaxed tracking-wide font-normal",
              "placeholder:text-ink-faint placeholder:font-normal",
              isReadOnly ? "text-ink-muted" : "text-palette-dark"
            )}
            placeholder={t('placeholder')}
            style={{
              resize: 'none',
              minHeight: '140px',
            }}
          />

          {/* Mention Autocomplete — connected accounts, plus LinkedIn Pages by URL */}
          {!isReadOnly && (
            <MentionAutocomplete
              textareaRef={textareaRef}
              socialAccounts={socialAccounts}
              onSelect={(account) => {
                // LinkedIn links a mention only on the exact display name, so
                // its text is the name; elsewhere @handle is what links.
                const handle = account.platform === 'linkedin'
                  ? account.accountName
                  : account.accountHandle || account.accountName
                // Add userTag BEFORE text change so the ref is updated when draft saves
                if (onUserTagsChange && account.platform === 'linkedin') {
                  const isOrg = account.accountType === 'organization'
                  const urn = String(account.accountId).startsWith('urn:li:')
                    ? account.accountId
                    : isOrg
                      ? `urn:li:organization:${account.accountId}`
                      : `urn:li:person:${account.accountId}`
                  const newTag: UserTag = {
                    username: account.accountName,
                    ...(account.accountHandle && { handle: account.accountHandle }),
                    platformId: urn,
                    platform: 'linkedin',
                    type: 'mention',
                  }
                  onUserTagsChange([...userTags, newTag])
                }
                insertMention(handle)
              }}
              lookupCompany={lookupCompany}
              onSelectCompany={(company) => {
                if (!onUserTagsChange) return
                if (!userTags.some(tag => tag.platformId === company.urn)) {
                  onUserTagsChange([...userTags, {
                    username: company.name,
                    ...(company.vanityName && { handle: company.vanityName }),
                    platformId: company.urn,
                    platform: 'linkedin',
                    type: 'mention',
                  }])
                }
                insertMention(company.name)
              }}
            />
          )}

        </div>
      </div>
    </div>
  )
}
