'use client'

import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { Info } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * An explanation behind a small mark that works on every input: a mouse
 * opens it on hover, a tap or a click toggles it, a tap outside or Escape
 * closes it, and keyboard focus opens it. A `title` attribute or a Radix
 * tooltip only ever answers hover, so on a phone the mark did nothing.
 *
 * `children` is what the reader sees; `text` is the explanation. With no
 * children the mark is an info icon and `text` is its accessible name; with
 * children, they name the button, so they carry their own screen-reader text.
 */
export function InfoMark({
  text,
  children,
  className,
  contentClassName,
  side = 'top',
  align = 'center',
}: {
  text: string
  children?: React.ReactNode
  className?: string
  contentClassName?: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
}) {
  const [open, setOpen] = React.useState(false)
  // The pointer that pressed last: a mouse already opened it on hover, so its
  // click must not close it again; a touch or pen press toggles.
  const pointer = React.useRef<string | null>(null)

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={children ? undefined : text}
          className={cn(
            'inline-flex shrink-0 cursor-help items-center rounded-sm text-ink-faint outline-none hover:text-ink focus-visible:ring-1 focus-visible:ring-ink-faint',
            className,
          )}
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') setOpen(true)
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setOpen(false)
          }}
          onPointerDown={(e) => {
            pointer.current = e.pointerType
          }}
          onFocus={() => {
            // Keyboard focus only: a press focuses the button too, and its
            // click decides.
            if (pointer.current === null) setOpen(true)
          }}
          onBlur={() => {
            pointer.current = null
          }}
          onClick={(e) => {
            // Radix toggles on click unless the event is prevented; the
            // toggle is ours so a mouse click keeps the hover open.
            e.preventDefault()
            const by = pointer.current
            pointer.current = null
            setOpen((was) => (by === 'mouse' ? true : !was))
          }}
        >
          {children ?? <Info className="h-3.5 w-3.5" aria-hidden />}
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          // Focus stays on the mark: the popover holds text, nothing to act on.
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            'z-50 max-w-[min(18rem,calc(100vw-16px))] rounded-md border border-rule bg-paper px-3 py-2 font-sans text-[12.5px] leading-snug text-ink-soft shadow-lg',
            contentClassName,
          )}
        >
          {text}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
