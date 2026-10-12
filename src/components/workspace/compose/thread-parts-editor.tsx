'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations'
import { THREAD_MAX_EXTRA_PARTS } from '@/lib/platforms/common/thread-chain'
import { PlatformOptionField, platformOptionInputClass } from './platform-option'

/**
 * The parts of an X or Threads thread that come after the post itself.
 *
 * The post body above is part 1. Each box here is one more part, published as
 * a reply to the one before it. Each has its own counter, measured the way the
 * platform measures it (X's weighted count, not `length`), because a part over
 * the limit would leave a broken thread at publish time; the validation bar
 * blocks it as well.
 */
export function ThreadPartsEditor({
  platform,
  parts,
  onChange,
  disabled = false,
}: {
  platform: Platform
  parts: string[]
  onChange: (parts: string[]) => void
  disabled?: boolean
}) {
  const t = useTranslations('compose.actions')
  const canAdd = !disabled && parts.length < THREAD_MAX_EXTRA_PARTS

  const update = (index: number, value: string) => {
    const next = [...parts]
    next[index] = value
    onChange(next)
  }
  const remove = (index: number) => onChange(parts.filter((_, i) => i !== index))
  const add = () => {
    if (canAdd) onChange([...parts, ''])
  }

  return (
    <PlatformOptionField
      label={t('thread.label')}
      hint={parts.length === 0 ? t('thread.hint') : undefined}
      action={
        parts.length > 0 ? (
          <span className="font-mono text-[10px] text-ink-muted tabular-nums">
            {t('thread.partCount', { count: parts.length + 1 })}
          </span>
        ) : undefined
      }
    >
      {parts.map((part, index) => {
        const check = validateTextForPlatform(platform, part)
        const over = !check.valid
        return (
          <div key={index} className="flex flex-col gap-1.5">
            <span className="flex items-center justify-between gap-3">
              <span className="font-sans text-[11.5px] font-semibold text-ink-soft">
                {t('thread.partLabel', { number: index + 2 })}
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'font-mono text-[10px] tabular-nums',
                    over ? 'text-danger' : 'text-ink-muted'
                  )}
                >
                  {check.characterCount}/{check.maxLength}
                </span>
                <button
                  type="button"
                  onClick={() => remove(index)}
                  disabled={disabled}
                  aria-label={t('thread.remove', { number: index + 2 })}
                  className={cn(
                    'h-5 w-5 flex items-center justify-center rounded-[3px] text-ink-muted hover:bg-band hover:text-ink',
                    disabled && 'opacity-50 cursor-not-allowed'
                  )}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </span>
            <textarea
              value={part}
              onChange={(e) => update(index, e.target.value)}
              placeholder={t('thread.placeholder')}
              disabled={disabled}
              rows={3}
              className={cn(
                platformOptionInputClass,
                'resize-y min-h-[72px] leading-[20px]',
                over && 'border-danger focus:border-danger',
                disabled && 'opacity-50 cursor-not-allowed'
              )}
            />
          </div>
        )
      })}
      <button
        type="button"
        onClick={add}
        disabled={!canAdd}
        className={cn(
          'self-start flex items-center gap-1.5 font-sans text-[12px] font-semibold text-ink hover:text-flame transition-colors',
          !canAdd && 'opacity-50 cursor-not-allowed hover:text-ink'
        )}
      >
        <Plus className="h-3.5 w-3.5" />
        {t('thread.add')}
      </button>
      {parts.length >= THREAD_MAX_EXTRA_PARTS && (
        <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
          {t('thread.max', { max: THREAD_MAX_EXTRA_PARTS + 1 })}
        </p>
      )}
    </PlatformOptionField>
  )
}
