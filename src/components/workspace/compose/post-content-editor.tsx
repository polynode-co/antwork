'use client'

import React from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SocialAccount, UserTag } from '@/types/database'
import { PLATFORM_TEXT_LIMITS, Platform } from '@/lib/platforms/common/text-validations'
import { MentionAutocomplete } from './mention-autocomplete'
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
  isGenerating?: boolean
  generatingText?: string
  isReadOnly?: boolean
  /** Account IDs the post targets. Used to derive the character limit. */
  selectedPlatforms?: string[]
  socialAccounts?: SocialAccount[]
  /** Renders in place of the textarea (e.g. TextSuggestionsView). */
  contentOverride?: React.ReactNode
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
  isGenerating = false,
  generatingText,
  isReadOnly = false,
  selectedPlatforms = [],
  socialAccounts = [],
  contentOverride,
  onUserTagsChange,
  userTags = [],
}: PostContentEditorProps) {
  const t = useTranslations('compose.editor')
  const textareaRef = React.useRef<HTMLTextAreaElement>(null)

  // Character limit: the most restrictive limit across the targeted accounts.
  const maxLength = React.useMemo(() => {
    const platforms = selectedPlatforms
      .map(id => socialAccounts.find(acc => acc.id === id))
      .filter((acc): acc is SocialAccount => acc !== undefined)
      .map(acc => acc.platform.toLowerCase() as Platform)

    if (platforms.length === 0) return DEFAULT_TEXT_LIMIT

    return platforms.reduce(
      (min, p) => Math.min(min, PLATFORM_TEXT_LIMITS[p] || DEFAULT_TEXT_LIMIT),
      DEFAULT_TEXT_LIMIT
    )
  }, [selectedPlatforms, socialAccounts])

  // Auto-resize textarea to fit content
  const autoResize = React.useCallback(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${textarea.scrollHeight}px`
    }
  }, [])

  // Auto-resize when content changes, or when the textarea reappears after
  // contentOverride is removed.
  const hasContentOverride = !!contentOverride
  React.useEffect(() => {
    autoResize()
  }, [content, autoResize, hasContentOverride])

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "transition-colors duration-200 relative overflow-visible flex flex-col",
          "bg-white dark:bg-[#141414]"
        )}
        style={{ minHeight: '180px' }}
      >
        {contentOverride ? (
          <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex flex-col">
            {contentOverride}
          </div>
        ) : (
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
              disabled={isGenerating || isReadOnly}
              className={cn(
                "border-0 bg-transparent whitespace-pre-wrap overflow-hidden pt-0 pl-0 pr-3 pb-4 focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed w-full rounded-md",
                "text-base leading-relaxed tracking-wide font-normal",
                "placeholder:text-gray-400 dark:placeholder:text-[#555555] placeholder:font-normal",
                (isGenerating || isReadOnly) ? "text-gray-500 dark:text-[#777777]" : "text-palette-dark dark:text-white"
              )}
              placeholder={t('placeholder')}
              style={{
                resize: 'none',
                minHeight: '140px',
              }}
            />

            {/* Mention Autocomplete — uses connected social accounts */}
            {!isReadOnly && (
              <MentionAutocomplete
                textareaRef={textareaRef}
                socialAccounts={socialAccounts}
                onSelect={(account) => {
                  const textarea = textareaRef.current
                  if (!textarea) return
                  const cursorPos = textarea.selectionStart
                  const text = textarea.value
                  const beforeAt = text.lastIndexOf('@', cursorPos - 1)
                  if (beforeAt === -1) return
                  const handle = account.accountHandle || account.accountName
                  // Add userTag BEFORE text change so the ref is updated when draft saves
                  if (onUserTagsChange && account.platform === 'linkedin') {
                    const isOrg = account.accountType === 'organization'
                    const urn = String(account.accountId).startsWith('urn:li:')
                      ? account.accountId
                      : isOrg
                        ? `urn:li:organization:${account.accountId}`
                        : `urn:li:person:${account.accountId}`
                    const newTag: UserTag = {
                      username: handle,
                      platformId: urn,
                      platform: 'linkedin',
                      type: 'mention',
                    }
                    onUserTagsChange([...userTags, newTag])
                  }
                  const newText = text.slice(0, beforeAt) + '@' + handle + ' ' + text.slice(cursorPos)
                  onChange(newText)
                  // Restore focus and cursor
                  setTimeout(() => {
                    const newCursorPos = beforeAt + 1 + handle.length + 1
                    textarea.focus()
                    textarea.setSelectionRange(newCursorPos, newCursorPos)
                  }, 0)
                }}
              />
            )}

            {/* Loading Overlay */}
            {isGenerating && (
              <div className="absolute inset-0 bg-white/80 dark:bg-[#141414]/80 backdrop-blur-sm flex items-center justify-center z-10">
                <div className="flex flex-col items-center gap-3">
                  <div className="relative">
                    <Loader2 className="h-8 w-8 animate-spin text-palette-orange" />
                    <Sparkles className="h-4 w-4 absolute -top-1 -right-1 text-palette-orange animate-pulse" />
                  </div>
                  <p className="text-palette-dark dark:text-white text-sm font-medium">{generatingText || t('generating')}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
