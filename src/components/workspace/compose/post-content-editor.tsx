'use client'

import React from 'react'
import { Building2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SocialAccount, UserTag } from '@/types/database'
import { plainTextHardCap } from '@/lib/platforms/common/text-validations'
import { MentionAutocomplete, type CompanyLookupResult, type MentionCompany } from './mention-autocomplete'
import { useAuth } from '@/components/auth/auth-context'
import { mentionLinking } from '@/lib/platforms/common/mention-rules'
import { findTaggedMentions, mentionAt, mentionSpansForView, tagProfileUrl, tagsForPlatforms } from '@/lib/posts/tagged-mentions'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import Image from 'next/image'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { getImageUrl } from '@/lib/image-utils'

const getMentionPlatformIcon = (platform: string): { src: string; unoptimized?: boolean } => {
  switch (platform) {
    case 'linkedin': return { src: '/linkedin-logo.svg' }
    case 'x': return { src: '/x-logo.svg' }
    case 'facebook': return { src: '/facebook-logo.svg' }
    case 'threads': return { src: '/threads-white-icon.webp', unoptimized: true }
    case 'youtube': return { src: '/youtube-logo.svg' }
    case 'instagram': return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok': return { src: '/tiktok-logo.svg' }
    case 'pinterest': return { src: '/pinterest-logo.svg' }
    case 'bluesky': return { src: '/bluesky-logo.svg' }
    case 'discord': return { src: '/discord-logo.svg' }
    case 'mastodon': return { src: '/mastodon-logo.svg' }
    case 'telegram': return { src: '/telegram-logo.svg' }
    case 'google_business': return { src: '/google-business-logo.png' }
    case 'slack': return { src: '/slack-logo.svg' }
    default: return { src: '' }
  }
}

const DEFAULT_TEXT_LIMIT = 3000

/** The text box both the textarea and its highlight mirror use. */
const TEXT_BOX =
  'block w-full m-0 pt-0 pl-0 pr-3 pb-4 whitespace-pre-wrap [overflow-wrap:break-word] text-[15px] leading-relaxed font-normal'

/** Link blue per platform, as the platform shows a tag. */
const TAG_COLOR: Partial<Record<string, string>> = { linkedin: '#0A66C2', instagram: '#00376B' }
const DEFAULT_TAG_COLOR = '#1D9BF0'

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

  // Company tagging only where this copy goes to LinkedIn alone (a LinkedIn
  // account's tab, or a post whose only targets are LinkedIn). On copy shared
  // with X or Instagram, "@Exampleco" would publish there as plain text.
  const { user } = useAuth()
  const linkedInAccountId = React.useMemo(() => {
    const targets = selectedPlatforms.map(id => socialAccounts.find(acc => acc.id === id))
    if (targets.length === 0 || targets.some(acc => acc?.platform !== 'linkedin')) return undefined
    return targets[0]?.id
  }, [selectedPlatforms, socialAccounts])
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

  // Only accounts on the platforms this copy goes to: on a LinkedIn copy an
  // @X handle links nothing.
  const mentionableAccounts = React.useMemo(() => {
    const platforms = new Set(
      selectedPlatforms.map(id => socialAccounts.find(acc => acc.id === id)?.platform).filter(Boolean),
    )
    return platforms.size === 0 ? socialAccounts : socialAccounts.filter(acc => platforms.has(acc.platform))
  }, [selectedPlatforms, socialAccounts])

  // Where an @mention in this copy will link, and where it will not, so the
  // box never promises a tag a platform drops. See mention-rules.ts.
  const mentionNote = React.useMemo(() => {
    const platforms = [...new Set(
      selectedPlatforms
        .map(id => socialAccounts.find(acc => acc.id === id)?.platform)
        .filter((p): p is SocialAccount['platform'] => !!p),
    )]
    const list = (ps: string[]) =>
      ps.map(p => (p === 'x' ? 'X' : p === 'youtube' ? 'YouTube' : getPlatformDisplayName(p))).join(', ')
    const linking = platforms.filter(p => mentionLinking(p) === 'handle')
    const plain = platforms.filter(p => mentionLinking(p) === 'none')
    const notes = [
      linking.length > 0 ? t('mentions.linksOn', { platforms: list(linking) }) : null,
      plain.length > 0 ? t('mentions.plainOn', { platforms: list(plain) }) : null,
      platforms.includes('linkedin') && platforms.length > 1 ? t('mentions.linkedinTab') : null,
    ].filter(Boolean)
    return notes.length > 0 ? notes.join(' ') : undefined
  }, [selectedPlatforms, socialAccounts, t])

  // The networks this copy goes to: one in an account's own tab, all of the
  // sharing accounts' in the shared one. Unknown until the accounts load.
  const viewPlatforms = React.useMemo<string[]>(
    () => [...new Set(selectedPlatforms
      .map(id => socialAccounts.find(acc => acc.id === id)?.platform)
      .filter((platform): platform is NonNullable<typeof platform> => !!platform))],
    [selectedPlatforms, socialAccounts],
  )

  // Chips are this copy's caption mentions: a tag for another network (the
  // LinkedIn company "EXSA" on the X copy) is not one of them. Instagram
  // people tags live in its options.
  const captionTags = React.useMemo(
    () => viewPlatforms.length > 0
      ? tagsForPlatforms(userTags, viewPlatforms)
      : userTags.filter(tag => tag.type !== 'photo_tag'),
    [userTags, viewPlatforms],
  )

  // Confirmed tags only: the mention menu stays shut inside one.
  const confirmedSpans = React.useMemo(
    () => (content ? findTaggedMentions(content, captionTags) : []),
    [content, captionTags],
  )

  // What links, and where to: each network links its own way, so on the X
  // copy "@EXSA" is x.com/EXSA even with a LinkedIn tag of that name.
  const tagSpans = React.useMemo(
    () => (!content ? [] : viewPlatforms.length > 0 ? mentionSpansForView(content, userTags, viewPlatforms) : confirmedSpans),
    [content, userTags, viewPlatforms, confirmedSpans],
  )

  const isInsideTag = React.useCallback((position: number) => mentionAt(confirmedSpans, position) !== null, [confirmedSpans])

  const highlighted = React.useMemo(() => {
    if (isReadOnly || !content) return null
    const spans = tagSpans
    if (spans.length === 0) return null
    const parts: React.ReactNode[] = []
    let cursor = 0
    for (const span of spans) {
      parts.push(content.slice(cursor, span.start))
      const url = tagProfileUrl(span.tag)
      const color = TAG_COLOR[span.platform ?? ''] ?? DEFAULT_TAG_COLOR
      parts.push(
        url ? (
          // The one part of the mirror that takes the mouse: a tag with a page
          // opens it, the way the platform's own link will. Everything else
          // falls through to the textarea underneath.
          <span
            key={span.start}
            role="link"
            title={url}
            style={{ color }}
            className="pointer-events-auto cursor-pointer hover:underline underline-offset-2"
            onMouseDown={(event) => {
              event.preventDefault()
              window.open(url, '_blank', 'noopener,noreferrer')
            }}
          >
            {content.slice(span.start, span.end)}
          </span>
        ) : (
          <span key={span.start} style={{ color }}>
            {content.slice(span.start, span.end)}
          </span>
        ),
      )
      cursor = span.end
    }
    // A trailing newline only takes up a line when something follows it.
    parts.push(content.slice(cursor) + (content.endsWith('\n') ? '\u200b' : ''))
    return parts
  }, [content, tagSpans, isReadOnly])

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

  /**
   * The whole white box reads as the text field, so a press on its empty
   * space (the padding around the textarea, the gap beside the chips) puts
   * the caret at the end of the caption. The textarea, the chips and anything
   * that takes a click of its own keep it.
   */
  const focusCaptionFromBox = (event: React.MouseEvent<HTMLDivElement>) => {
    const textarea = textareaRef.current
    if (!textarea || textarea.disabled || event.button !== 0) return
    const target = event.target
    // React bubbles events out of portals (the mention list); only the box's
    // own DOM counts.
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
    if (target.closest('textarea, input, a, button, [role="link"], [data-caption-chip]')) return
    event.preventDefault()
    textarea.focus()
    const end = textarea.value.length
    textarea.setSelectionRange(end, end)
  }

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "transition-colors duration-200 relative overflow-visible flex flex-col",
          "bg-white",
          !isReadOnly && "cursor-text"
        )}
        style={{ minHeight: '150px' }}
        onMouseDown={focusCaptionFromBox}
      >
        <div className="pt-3 pl-4 pb-4 pr-0.5 relative flex flex-col">
          {/* Mention chips bar */}
          {captionTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-2">
              {captionTags.map((tag, i) => {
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
                    data-caption-chip
                    className="cursor-default inline-flex items-center gap-1.5 pl-1 pr-1.5 py-0.5 rounded-full bg-band border border-rule font-sans text-[12px] font-semibold text-ink"
                  >
                    <span className="relative flex-shrink-0">
                      <Avatar className="w-4 h-4 border border-rule">
                        {profileUrl ? (
                          <AvatarImage
                            src={profileUrl}
                            alt={tag.username}
                            className="object-cover"
                            {...(!isGCS ? { unoptimized: 'true' } : {})}
                          />
                        ) : null}
                        <AvatarFallback className="bg-paper text-ink-muted text-[7px]">
                          {!account && tag.platformId?.startsWith('urn:li:organization:')
                            ? <Building2 className="w-2.5 h-2.5" />
                            : tag.username.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      {icon.src && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-paper border border-rule flex items-center justify-center">
                          <Image
                            src={icon.src}
                            alt={tag.platform || ''}
                            width={6}
                            height={6}
                            className="object-contain"
                            unoptimized={icon.unoptimized}
                          />
                        </span>
                      )}
                    </span>
                    {(() => {
                      const url = tagProfileUrl(tag)
                      return url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t('mentions.openPage')}
                          className="hover:underline underline-offset-2"
                        >
                          @{tag.username}
                        </a>
                      ) : (
                        <>@{tag.username}</>
                      )
                    })()}
                    <button
                      type="button"
                      onClick={() => onUserTagsChange?.(userTags.filter(other => other !== tag))}
                      className="ml-0.5 text-ink-faint hover:text-ink transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          )}
          <div className="relative">
            {/* Confirmed tags read as links, the way the platform will show
                them. A textarea cannot colour part of its text, so a mirror of
                the text sits over it and the textarea's own text goes clear;
                typing, the caret and selection stay the textarea's. Both share
                TEXT_BOX so their lines wrap identically. */}
            {highlighted && (
              <div
                aria-hidden
                className={cn(TEXT_BOX, 'absolute inset-0 pointer-events-none text-palette-dark')}
              >
                {highlighted}
              </div>
            )}
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => onChange(e.target.value)}
              maxLength={maxLength}
              disabled={isReadOnly}
              className={cn(
                TEXT_BOX,
                "border-0 bg-transparent overflow-hidden focus-visible:ring-0 focus-visible:outline-none disabled:cursor-not-allowed",
                "placeholder:text-ink-faint placeholder:font-normal",
                highlighted
                  ? "text-transparent caret-palette-dark selection:bg-flame/20"
                  : isReadOnly ? "text-ink-muted" : "text-palette-dark"
              )}
              placeholder={t('placeholder')}
              style={{
                resize: 'none',
                minHeight: '140px',
              }}
            />
          </div>

          {/* Mention Autocomplete — connected accounts, plus LinkedIn Pages by URL */}
          {!isReadOnly && (
            <MentionAutocomplete
              textareaRef={textareaRef}
              socialAccounts={mentionableAccounts}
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
              note={mentionNote}
              isInsideTag={isInsideTag}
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
