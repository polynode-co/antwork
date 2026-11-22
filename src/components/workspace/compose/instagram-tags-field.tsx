'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { BadgeCheck, X } from 'lucide-react'
import type { UserTag } from '@/types/database'
import { useAuth } from '@/components/auth/auth-context'
import type { InstagramTagCheck } from '@/lib/platforms/instagram/tag-lookup'
import { cn } from '@/lib/utils'
import { isPathMediaType } from '@/lib/platforms/common/media-specs'
import { instagramMediaTags, normalizeInstagramUsername } from '@/lib/platforms/instagram/user-tags'
import { PlatformOptionField, platformOptionInputClass } from './platform-option'

interface InstagramTagsFieldProps {
  workspaceId: string
  accountId: string
  userTags: UserTag[]
  onUserTagsChange: (tags: UserTag[]) => void
  mediaUrls: string[]
  publishType: 'timeline' | 'story' | 'reel'
  disabled?: boolean
}

/**
 * Tag people on an Instagram post's media (`user_tags`), separate from
 * @mentions in the caption. A photo takes a position: click where the person
 * is, then name them. A reel takes names only. On a carousel each photo has
 * its own tags. The publisher maps these per container (instagram/user-tags.ts).
 */
export function InstagramTagsField({ workspaceId, accountId, userTags, onUserTagsChange, mediaUrls, publishType, disabled }: InstagramTagsFieldProps) {
  const t = useTranslations('compose.actions.instagramTags')
  const [imageIndex, setImageIndex] = React.useState(0)
  const [pending, setPending] = React.useState<{ x: number; y: number } | null>(null)
  const [username, setUsername] = React.useState('')
  const [invalid, setInvalid] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [focused, setFocused] = React.useState(false)
  const [highlight, setHighlight] = React.useState(-1)
  const { suggestions, check } = useInstagramTagHelp(workspaceId, accountId, username, focused)

  const firstIsVideo = mediaUrls.length > 0 && isPathMediaType(mediaUrls[0], 'video')
  // A single video is a reel (or a video story): names, no positions. A
  // carousel tags its photos; its videos take no tags.
  const namesOnly = mediaUrls.length === 1 && firstIsVideo
  const images = mediaUrls
    .map((url, index) => ({ url, index }))
    .filter(item => !isPathMediaType(item.url, 'video'))
  const current = images.find(img => img.index === imageIndex) ?? images[0]

  const tags = instagramMediaTags(userTags)
  const others = userTags.filter(tag => !tags.includes(tag))

  React.useEffect(() => {
    if (pending) inputRef.current?.focus()
  }, [pending])

  const add = (picked?: string) => {
    const normalized = normalizeInstagramUsername(picked ?? username)
    if (!normalized) {
      setInvalid(true)
      return
    }
    const tag: UserTag = {
      username: normalized,
      platform: 'instagram',
      type: 'photo_tag',
      ...(!namesOnly && pending && { x: pending.x, y: pending.y }),
      ...(!namesOnly && current && current.index > 0 && { mediaIndex: current.index }),
    }
    const sameSpot = (other: UserTag) =>
      other.username === normalized && (namesOnly || (other.mediaIndex ?? 0) === (tag.mediaIndex ?? 0))
    onUserTagsChange([...others, ...tags.filter(other => !sameSpot(other)), tag])
    setUsername('')
    setPending(null)
    setInvalid(false)
    setHighlight(-1)
  }

  const remove = (tag: UserTag) => onUserTagsChange(userTags.filter(other => other !== tag))

  if (mediaUrls.length === 0) {
    return (
      <PlatformOptionField label={t('label')} hint={t('needsMedia')}>
        {null}
      </PlatformOptionField>
    )
  }

  // Handles this account tagged before that start with what is typed, minus
  // the one typed in full and those already on this photo.
  const typed = username.trim().replace(/^@/, '').toLowerCase()
  const onThisSpot = new Set(
    tags.filter(tag => namesOnly || (tag.mediaIndex ?? 0) === (current?.index ?? 0)).map(tag => tag.username),
  )
  const matches = suggestions
    .filter(s => s.startsWith(typed) && s !== typed && !onThisSpot.has(s))
    .slice(0, 5)
  const showMatches = focused && matches.length > 0

  const usernameInput = (
    <div className="flex flex-col gap-1.5">
      <div className="relative flex items-center gap-2">
        <input
          ref={inputRef}
          value={username}
          disabled={disabled}
          placeholder={t('placeholder')}
          role="combobox"
          aria-expanded={showMatches}
          aria-autocomplete="list"
          autoComplete="off"
          onFocus={() => setFocused(true)}
          // After a click on a suggestion has landed.
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onChange={e => { setUsername(e.target.value); setInvalid(false); setHighlight(-1) }}
          onKeyDown={e => {
            if (showMatches && e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(h + 1, matches.length - 1)) }
            if (showMatches && e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(h - 1, -1)) }
            if (e.key === 'Enter') { e.preventDefault(); add(showMatches && highlight >= 0 ? matches[highlight] : undefined) }
            if (e.key === 'Escape') { setPending(null); setUsername('') }
          }}
          className={cn(platformOptionInputClass, 'flex-1 min-w-0', invalid && 'border-[#C2410C]')}
        />
        <button
          type="button"
          onClick={() => add()}
          disabled={disabled || !username.trim()}
          className="px-3 py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
        >
          {t('add')}
        </button>
        {showMatches && (
          <ul
            role="listbox"
            className="absolute left-0 right-[64px] top-full z-20 mt-1 overflow-hidden rounded-[4px] border-[1.5px] border-ink bg-paper shadow-[0_3px_0_0_theme(colors.lift)]"
          >
            <li className="px-2.5 pt-2 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
              {t('taggedBefore')}
            </li>
            {matches.map((s, i) => (
              <li key={s} role="option" aria-selected={i === highlight}>
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => add(s)}
                  className={cn(
                    'w-full px-2.5 py-1.5 text-left font-sans text-[13px] text-ink hover:bg-band',
                    i === highlight && 'bg-band',
                  )}
                >
                  @{s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {check && check.username === normalizeInstagramUsername(username) && (
        check.status === 'found' ? (
          <div className="flex items-center gap-2 font-sans text-[12px] text-ink">
            {check.pictureUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- an Instagram CDN avatar, 20px
              <img src={check.pictureUrl} alt="" width={20} height={20} className="h-5 w-5 rounded-full object-cover" />
            )}
            <span className="font-semibold">{check.name || `@${check.username}`}</span>
            {check.name && <span className="text-ink-muted">@{check.username}</span>}
            <BadgeCheck className="h-3.5 w-3.5 text-[#2F7D4F]" aria-label={t('found')} />
          </div>
        ) : (
          <p className="font-sans text-[11.5px] text-ink-muted">{t('unchecked', { username: check.username })}</p>
        )
      )}
    </div>
  )

  return (
    <PlatformOptionField
      label={t('label')}
      hint={namesOnly
        ? (publishType === 'story' ? t('hintStoryVideo') : t('hintReel'))
        : t('hintPhoto')}
    >
      {!namesOnly && current && (
        <div className="flex flex-col gap-2">
          {images.length > 1 && (
            <div className="flex gap-1.5 flex-wrap">
              {images.map((img, n) => (
                <button
                  key={img.url}
                  type="button"
                  onClick={() => { setImageIndex(img.index); setPending(null) }}
                  className={cn(
                    'font-mono text-[10px] font-semibold uppercase tracking-[0.1em] px-2 py-1 rounded-[3px] border',
                    img.index === current.index ? 'border-ink bg-paper text-ink' : 'border-rule bg-band text-ink-muted hover:text-ink',
                  )}
                >
                  {t('photoN', { n: n + 1 })}
                </button>
              ))}
            </div>
          )}
          <div
            className={cn('relative w-full overflow-hidden rounded-[4px] border border-rule bg-band', !disabled && 'cursor-crosshair')}
            onClick={e => {
              if (disabled) return
              const rect = e.currentTarget.getBoundingClientRect()
              setPending({
                x: Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 1000,
                y: Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 1000,
              })
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- user media at its own aspect ratio; positions are fractions of it */}
            <img src={current.url} alt="" className="block w-full h-auto max-h-[320px] object-contain select-none" draggable={false} />
            {tags
              .filter(tag => (tag.mediaIndex ?? 0) === current.index && typeof tag.x === 'number' && typeof tag.y === 'number')
              .map(tag => (
                <span
                  key={`${tag.username}-${tag.x}-${tag.y}`}
                  className="absolute -translate-x-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-[3px] bg-ink text-paper font-sans text-[11px] font-semibold whitespace-nowrap pointer-events-none"
                  style={{ left: `${tag.x! * 100}%`, top: `${tag.y! * 100}%` }}
                >
                  @{tag.username}
                </span>
              ))}
            {pending && (
              <span
                className="absolute w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-flame ring-2 ring-paper pointer-events-none"
                style={{ left: `${pending.x * 100}%`, top: `${pending.y * 100}%` }}
              />
            )}
          </div>
          {pending ? usernameInput : (
            <p className="font-sans text-[12px] text-ink-muted">{t('clickToTag')}</p>
          )}
        </div>
      )}

      {namesOnly && usernameInput}
      {invalid && <p className="font-sans text-[11.5px] text-[#C2410C]">{t('invalid')}</p>}

      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map(tag => (
            <span
              key={`${tag.username}-${tag.mediaIndex ?? 0}-${tag.x}`}
              className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full bg-band border border-rule font-sans text-[12px] font-semibold text-ink"
            >
              <a
                href={`https://www.instagram.com/${encodeURIComponent(tag.username.replace(/^@/, ''))}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline underline-offset-2"
              >
                @{tag.username}
              </a>
              {images.length > 1 && (
                <span className="font-mono text-[10px] text-ink-muted">
                  {t('photoN', { n: images.findIndex(img => img.index === (tag.mediaIndex ?? 0)) + 1 })}
                </span>
              )}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => remove(tag)}
                  aria-label={t('remove', { username: tag.username })}
                  className="text-ink-faint hover:text-ink transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </PlatformOptionField>
  )
}

/**
 * The account's past tags (loaded once, when the field is first focused) and
 * the typed handle looked up on Instagram once typing pauses. Both are hints:
 * a failed request shows nothing, and the user can tag any handle.
 */
function useInstagramTagHelp(workspaceId: string, accountId: string, username: string, focused: boolean) {
  const { user } = useAuth()
  const [suggestions, setSuggestions] = React.useState<string[]>([])
  const [check, setCheck] = React.useState<InstagramTagCheck | null>(null)
  const loaded = React.useRef(false)

  const get = React.useCallback(
    async (query: string) => {
      if (!user) return null
      const token = await user.getIdToken()
      const res = await fetch(`/api/socials/instagram/tags?workspaceId=${encodeURIComponent(workspaceId)}&accountId=${encodeURIComponent(accountId)}${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      return res.ok ? res.json() : null
    },
    [user, workspaceId, accountId],
  )

  React.useEffect(() => {
    if (!focused || loaded.current) return
    loaded.current = true
    get('')
      .then(data => { if (Array.isArray(data?.suggestions)) setSuggestions(data.suggestions) })
      // error-reporting: log-only — suggestions are a convenience; typing a handle still works.
      .catch(() => {})
  }, [focused, get])

  const normalized = normalizeInstagramUsername(username)
  React.useEffect(() => {
    if (!normalized) return
    let live = true
    const timer = setTimeout(() => {
      get(`&username=${encodeURIComponent(normalized)}`)
        .then(data => { if (live && data?.check) setCheck(data.check) })
        // error-reporting: log-only — the check only decorates the tag.
        .catch(() => {})
    }, 500)
    return () => { live = false; clearTimeout(timer) }
  }, [normalized, get])

  return { suggestions, check }
}
