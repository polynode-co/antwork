import type { ReactNode } from 'react'
import { Anty } from '@/components/brand/anty'
import { cn } from '@/lib/utils'

/**
 * The marketing site's closing call to action, with Anty perched on it.
 *
 * Replaces the full-bleed ink CTA sections (2026-10-09). Both variants come
 * from the "Anty on the marketing site" board in `antwork.pen`: the same
 * flame-tint raised card as `BlogCta`, with Anty standing on a border the
 * card already has, so the mascot never sits inside the copy.
 *
 * - `centered`: a page's final CTA. Anty carries a post along the top edge.
 *   Capped at 1000px, the landing FAQ's column, so it never runs wider than
 *   the content above it.
 * - `split`: the shorter text-and-button bar (`PageCta`). Anty waves from the
 *   top edge above the button, which is where the eye should land.
 */
export function AntyCta({
  title,
  description,
  action,
  fine,
  variant = 'centered',
  className,
}: {
  title: string
  description?: string
  /** The button. Pass a `raisedClass('primary', …)` link or button. */
  action: ReactNode
  /** One quiet line under the button: "no card", the price, and so on. */
  fine?: string
  variant?: 'centered' | 'split'
  className?: string
}) {
  const card =
    'bg-flame-tint border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)]'

  if (variant === 'split') {
    return (
      <div className={cn('relative mt-16', className)}>
        <Anty
          pose="hello"
          height={72}
          className="absolute bottom-full right-8 md:right-14 translate-y-[4px] z-10"
        />
        <div
          className={cn(
            card,
            'flex flex-col sm:flex-row sm:items-center justify-between gap-6 px-6 md:px-10 py-8 md:py-10'
          )}
        >
          <div className="flex flex-col gap-2 max-w-xl">
            <h2 className="font-ibm-plex font-bold text-ink text-[24px] md:text-[30px] leading-[1.15] tracking-[-0.015em]">
              {title}
            </h2>
            {description && (
              <p className="font-sans text-[14.5px] leading-[1.6] text-ink-soft">{description}</p>
            )}
          </div>
          <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
            {action}
            {fine && <span className="font-sans text-[13px] text-ink-muted">{fine}</span>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <section className={cn('px-[18px] md:px-10 lg:px-20 pt-32 pb-20 md:pt-36 md:pb-24', className)}>
      <div className="relative mx-auto max-w-[1000px]">
        <Anty
          pose="carrying"
          height={104}
          className="absolute left-1/2 -translate-x-1/2 bottom-full translate-y-[5px] z-10"
        />
        <div
          className={cn(
            card,
            'flex flex-col items-center gap-6 text-center px-6 py-12 sm:px-10 md:px-16 md:py-16'
          )}
        >
          <h2 className="font-ibm-plex font-bold text-ink text-[32px] md:text-[48px] leading-[1.08] tracking-[-0.02em] whitespace-pre-line">
            {title}
          </h2>
          {description && (
            <p className="font-sans text-[16px] md:text-[18px] leading-[1.6] text-ink-soft max-w-[640px]">
              {description}
            </p>
          )}
          {action}
          {fine && <span className="font-sans text-[14px] text-ink-muted">{fine}</span>}
        </div>
      </div>
    </section>
  )
}
