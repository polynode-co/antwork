'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { copyToClipboard } from '@/lib/clipboard'
import { cn } from '@/lib/utils'

/**
 * The Developer dialogs' frame (antwork.pen nL7Wv / v9HYk): a white card over
 * the dimmed page, a 16px semibold title with an optional icon and mono
 * eyebrow, the body, and a band footer for the buttons.
 *
 * `locked` is for the one-time reveals: no close button, no Escape, no click
 * outside. The only way out is the footer's "I have copied it", because the
 * secret is gone for good once the dialog closes.
 */
export function DeveloperDialog({
  open,
  onOpenChange,
  title,
  icon,
  eyebrow,
  description,
  children,
  footer,
  locked = false,
  accent = false,
  closeLabel,
  className,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  icon?: React.ReactNode
  eyebrow?: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  footer?: React.ReactNode
  locked?: boolean
  /** The flame top edge of a one-time reveal. */
  accent?: boolean
  closeLabel: string
  className?: string
}) {
  const block = (e: Event) => locked && e.preventDefault()
  return (
    <DialogPrimitive.Root open={open} onOpenChange={next => (locked && !next ? undefined : onOpenChange(next))}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/30 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-w-[470px] max-h-[calc(100dvh-2rem)] overflow-y-auto',
            'flex flex-col rounded-[8px] bg-white text-ink shadow-[0_12px_40px_-12px_rgba(26,26,26,0.35)] focus:outline-none',
            accent ? 'border-[1.5px] border-ink border-t-[3px] border-t-flame' : 'border border-rule',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-3 px-5 pt-5">
            <div className="flex flex-col gap-2 min-w-0">
              <DialogPrimitive.Title className="flex flex-wrap items-center gap-2 font-sans text-[16px] font-semibold leading-snug text-ink">
                {icon}
                <span className="min-w-0 break-words">{title}</span>
                {eyebrow && (
                  <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-flame">{eyebrow}</span>
                )}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="font-sans text-[13px] leading-[1.5] text-ink-soft">{description}</DialogPrimitive.Description>
              ) : (
                <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
              )}
            </div>
            {!locked && (
              <DialogPrimitive.Close aria-label={closeLabel} title={closeLabel} className="p-1 -m-1 text-ink-muted hover:text-ink">
                <X className="w-4 h-4" />
              </DialogPrimitive.Close>
            )}
          </div>
          {children && <div className="flex flex-col gap-4 px-5 pt-4 pb-5">{children}</div>}
          {footer && <div className="flex flex-wrap items-center gap-2 px-5 py-3.5 border-t border-rule bg-band">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/** What a copy button shows: nothing yet, the copy, or that it failed. */
export type CopyState = 'idle' | 'copied' | 'failed'

/**
 * Copy to the clipboard and show the outcome. "Copied" lasts two seconds; a
 * refused copy stays on "failed", so the button keeps saying to select the
 * value (which stays on screen) and copy it by hand.
 */
export async function copyText(text: string, setState: (s: CopyState) => void) {
  if (await copyToClipboard(text)) {
    setState('copied')
    setTimeout(() => setState('idle'), 2000)
  } else {
    setState('failed')
  }
}
