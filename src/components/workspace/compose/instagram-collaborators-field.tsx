'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { normalizeInstagramUsername } from '@/lib/platforms/instagram/user-tags'
import { INSTAGRAM_MAX_COLLABORATORS } from '@/lib/platforms/instagram/collaborators'
import { PlatformOptionField, platformOptionInputClass } from './platform-option'

interface InstagramCollaboratorsFieldProps {
  collaborators: string[]
  onChange: (collaborators: string[]) => void
  publishType: 'timeline' | 'story' | 'reel'
  disabled?: boolean
}

/**
 * Invite up to 3 accounts as co-authors of an Instagram feed post, Reel or
 * carousel (a Collab post, `instagram/collaborators.ts`). Each has to accept
 * the invite on Instagram before the post shows on its profile. A story takes
 * none: the names stay here but are not saved while the post is a story, and
 * the field says so.
 */
export function InstagramCollaboratorsField({ collaborators, onChange, publishType, disabled }: InstagramCollaboratorsFieldProps) {
  const t = useTranslations('compose.actions.instagramCollaborators')
  const [username, setUsername] = React.useState('')
  const [problem, setProblem] = React.useState<'invalid' | 'full' | null>(null)
  const full = collaborators.length >= INSTAGRAM_MAX_COLLABORATORS
  const story = publishType === 'story'

  const add = () => {
    const normalized = normalizeInstagramUsername(username)
    if (!normalized) return setProblem('invalid')
    if (collaborators.includes(normalized)) {
      setUsername('')
      return setProblem(null)
    }
    if (full) return setProblem('full')
    onChange([...collaborators, normalized])
    setUsername('')
    setProblem(null)
  }

  return (
    <PlatformOptionField label={t('label')} hint={t('hint', { max: INSTAGRAM_MAX_COLLABORATORS })}>
      {story && (
        <p className="font-sans text-[12px] leading-snug text-[#C2410C]" data-testid="collaborators-story-note">
          {collaborators.length ? t('storyDropped') : t('storyNone')}
        </p>
      )}
      {!story && !full && (
        <div className="flex items-center gap-2">
          <input
            value={username}
            disabled={disabled}
            placeholder={t('placeholder')}
            autoComplete="off"
            onChange={e => { setUsername(e.target.value); setProblem(null) }}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); add() }
            }}
            className={cn(platformOptionInputClass, 'flex-1 min-w-0', problem && 'border-[#C2410C]')}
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
      )}
      {problem && (
        <p className="font-sans text-[11.5px] text-[#C2410C]">
          {problem === 'invalid' ? t('invalid') : t('full', { max: INSTAGRAM_MAX_COLLABORATORS })}
        </p>
      )}
      {collaborators.length > 0 && (
        <div className={cn('flex flex-wrap gap-1.5', story && 'opacity-50')}>
          {collaborators.map(name => (
            <span
              key={name}
              className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full bg-band border border-rule font-sans text-[12px] font-semibold text-ink"
            >
              <a
                href={`https://www.instagram.com/${encodeURIComponent(name)}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline underline-offset-2"
              >
                @{name}
              </a>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(collaborators.filter(other => other !== name))}
                  aria-label={t('remove', { username: name })}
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
