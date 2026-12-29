'use client'

import React from 'react'
import { cn } from '@/lib/utils'

/** A choice between a few answers. `value` null shows none chosen, which is a state of its own here. */
export function Segmented<T extends string>({
  labelledBy,
  label,
  options,
  value,
  onChange,
  invalid,
  disabled,
  className,
}: {
  labelledBy?: string
  label?: string
  options: { value: T; label: string }[]
  value: T | null
  onChange: (value: T) => void
  invalid?: boolean
  disabled?: boolean
  className?: string
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const chosen = options.findIndex((o) => o.value === value)
  const move = (from: number, step: number) => {
    const next = (from + step + options.length) % options.length
    onChange(options[next].value)
    refs.current[next]?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-label={label}
      aria-invalid={invalid || undefined}
      className={cn(
        'flex h-[38px] overflow-hidden rounded-[6px] border bg-white',
        invalid ? 'border-flame ring-1 ring-flame' : 'border-rule-strong',
        disabled && 'opacity-50',
        className,
      )}
    >
      {options.map((option, index) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active || (chosen === -1 && index === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault()
                move(index, 1)
              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault()
                move(index, -1)
              }
            }}
            className={cn(
              'flex-1 whitespace-nowrap px-3 font-sans text-[13.5px] transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame',
              index > 0 && 'border-l border-rule',
              active ? 'bg-ink font-semibold text-white' : 'text-ink hover:bg-band',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
