'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  YOUTUBE_TAGS_MAX_LENGTH,
  normalizeTagList,
  youtubeTagsLength,
  youtubeTagsProblem,
} from '@/lib/platforms/youtube/tags'
import { PlatformOptionField, platformOptionInputClass } from './platform-option'

/**
 * What the Tags field's text stores, and how much of YouTube's total is left.
 *
 * The field says comma-separated, so the text always splits on commas: "home
 * battery" stays one tag. The list then goes through the server's own
 * normalisation and count (`youtube/tags.ts`), so the remaining number here is
 * the one `platform_options.tags` is refused past over MCP and the API.
 */
export function youtubeTagsFieldState(text: string): {
  tags: string[]
  remaining: number
  problem: ReturnType<typeof youtubeTagsProblem>
} {
  const tags = normalizeTagList(text.split(',')) ?? []
  return {
    tags,
    remaining: YOUTUBE_TAGS_MAX_LENGTH - youtubeTagsLength(tags),
    problem: youtubeTagsProblem(tags),
  }
}

const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((tag, i) => tag === b[i])

/**
 * YouTube video tags (`snippet.tags`), apart from the post's visible
 * hashtags. Empty, the hashtags are the tags, as before the field existed.
 */
export function YouTubeTagsField({
  tags,
  onTagsChange,
  disabled,
}: {
  tags: string[] | undefined
  onTagsChange: (tags: string[]) => void
  disabled?: boolean
}) {
  const t = useTranslations('compose.actions')
  const stored = React.useMemo(() => tags ?? [], [tags])
  const [text, setText] = React.useState(() => stored.join(', '))
  const state = youtubeTagsFieldState(text)

  // The text is what the person typed (a trailing comma, a half-written tag);
  // it is replaced only when the stored list changes from outside, such as a
  // post loading into the composer.
  const storedRef = React.useRef(stored)
  React.useEffect(() => {
    if (sameTags(storedRef.current, stored)) return
    storedRef.current = stored
    setText((current) => (sameTags(youtubeTagsFieldState(current).tags, stored) ? current : stored.join(', ')))
  }, [stored])

  const over = state.remaining < 0

  return (
    <PlatformOptionField
      label={t('youtubeTags')}
      hint={t('tooltips.youtubeTags')}
      action={
        <span
          className={cn('font-mono text-[10px] tabular-nums', over ? 'text-[#C2410C]' : 'text-ink-muted')}
          aria-live="polite"
        >
          {t('youtubeTagsRemaining', { count: state.remaining })}
        </span>
      }
    >
      <Input
        data-options-field="youtube-tags"
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          const { tags: nextTags } = youtubeTagsFieldState(next)
          storedRef.current = nextTags
          onTagsChange(nextTags)
        }}
        placeholder={t('youtubeTagsPlaceholder')}
        disabled={disabled}
        aria-invalid={state.problem ? true : undefined}
        className={cn(
          platformOptionInputClass,
          state.problem && 'border-[#C2410C]',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
      />
    </PlatformOptionField>
  )
}
