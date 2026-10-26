'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import type { UserTag } from '@/types/database'
import { cn } from '@/lib/utils'
import { isPathMediaType } from '@/lib/platforms/common/media-specs'
import { instagramMediaTags, normalizeInstagramUsername } from '@/lib/platforms/instagram/user-tags'
import { PlatformOptionField, platformOptionInputClass } from './platform-option'

interface InstagramTagsFieldProps {
  userTags: UserTag[]
  onUserTagsChange: (tags: UserTag[]) => void
  mediaUrls: string[]
  publishType: 'timeline' | 'story'
  disabled?: boolean
}

/**
 * Tag people on an Instagram post's media (`user_tags`), separate from
 * @mentions in the caption. A photo takes a position: click where the person
 * is, then name them. A reel takes names only. On a carousel each photo has
 * its own tags. The publisher maps these per container (instagram/user-tags.ts).
 */
export function InstagramTagsField({ userTags, onUserTagsChange, mediaUrls, publishType, disabled }: InstagramTagsFieldProps) {
  const t = useTranslations('compose.actions.instagramTags')
  const [imageIndex, setImageIndex] = React.useState(0)
  const [pending, setPending] = React.useState<{ x: number; y: number } | null>(null)
  const [username, setUsername] = React.useState('')
  const [invalid, setInvalid] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)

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

  const add = () => {
    const normalized = normalizeInstagramUsername(username)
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
  }

  const remove = (tag: UserTag) => onUserTagsChange(userTags.filter(other => other !== tag))

  if (mediaUrls.length === 0) {
    return (
      <PlatformOptionField label={t('label')} hint={t('needsMedia')}>
        {null}
      </PlatformOptionField>
    )
  }

  const usernameInput = (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        value={username}
        disabled={disabled}
        placeholder={t('placeholder')}
        onChange={e => { setUsername(e.target.value); setInvalid(false) }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); add() }
          if (e.key === 'Escape') { setPending(null); setUsername('') }
        }}
        className={cn(platformOptionInputClass, 'flex-1 min-w-0', invalid && 'border-[#C2410C]')}
      />
      <button
        type="button"
        onClick={add}
        disabled={disabled || !username.trim()}
        className="px-3 py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
      >
        {t('add')}
      </button>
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
              @{tag.username}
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
