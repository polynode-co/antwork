'use client'

import * as React from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

/**
 * The pieces every Settings section is built from (antwork.pen cEn6N /
 * j7zyel): a heading with an optional mono tag, a white card of rows, each row
 * a label and hint on the left and its control on the right, and a footer row
 * for Save. One file so the two halves of the page cannot drift apart.
 */

export const fieldInputClass =
  'w-full h-[34px] px-3 bg-white border border-rule-strong rounded-[6px] font-sans text-[13.5px] text-ink placeholder:text-ink-faint outline-none focus:border-ink transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

/** A section of the page: heading, sentence under it, then its card. */
export function SettingsSection({
  id,
  title,
  tag,
  description,
  aside,
  action,
  focusable = false,
  children,
}: {
  id: string
  title: string
  /** A button elsewhere on the page takes you here (`goToSection`), so the section can hold focus. */
  focusable?: boolean
  /** The mono note beside the heading: "4 ON", "3 OF 10 SEATS", "AGENCY". */
  tag?: string
  description?: string
  /** A mono note at the right of the heading row: "POSTS RESET 1 DEC". */
  aside?: string
  /** A control at the right of the heading row: "Card and invoices", the interval toggle. */
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      tabIndex={focusable ? -1 : undefined}
      className="scroll-mt-6 flex flex-col gap-3 focus:outline-none"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id={`${id}-title`} className="flex items-baseline gap-2.5 font-sans text-[14.5px] font-semibold text-ink">
            {title}
            {tag && (
              <span className="font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-ink-warm">{tag}</span>
            )}
          </h2>
          {description && <p className="font-sans text-[13px] text-ink-soft">{description}</p>}
        </div>
        {aside && (
          <span className="pb-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-warm">{aside}</span>
        )}
        {action}
      </div>
      {children}
    </section>
  )
}

/** The white card a section's rows sit in. `danger` is the delete card. */
export function SettingsCard({
  children,
  danger = false,
  className,
}: {
  children: React.ReactNode
  danger?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col bg-white border rounded-[6px] divide-y overflow-hidden',
        danger ? 'border-danger divide-danger/30' : 'border-rule divide-rule',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * One row: label and hint on the left, the control on the right. `stack`
 * puts the control under the text on a phone; wide controls (inputs) stack,
 * a switch or a small button stays beside the text.
 */
export function SettingsRow({
  label,
  labelFor,
  qualifier,
  hint,
  children,
  stack = true,
  className,
}: {
  label: React.ReactNode
  labelFor?: string
  /** A mono qualifier beside the label: "OPTIONAL". */
  qualifier?: string
  hint?: React.ReactNode
  children?: React.ReactNode
  stack?: boolean
  className?: string
}) {
  const Label = labelFor ? 'label' : 'span'
  return (
    <div
      className={cn(
        'flex gap-x-6 gap-y-3 px-4 py-3.5',
        stack ? 'flex-col md:flex-row md:items-center' : 'flex-row items-center',
        className,
      )}
    >
      <div className="flex-1 md:flex-none md:w-[236px] min-w-0 flex flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <Label {...(labelFor ? { htmlFor: labelFor } : {})} className="font-sans text-[13.5px] font-medium text-ink">
            {label}
          </Label>
          {qualifier && (
            <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm">{qualifier}</span>
          )}
        </span>
        {hint && <span className="font-sans text-[12px] leading-[17px] text-ink-muted">{hint}</span>}
      </div>
      {children !== undefined && <div className="md:flex-1 min-w-0 flex items-center">{children}</div>}
    </div>
  )
}

/** The footer row of a form card: whether anything is unsaved, and Save. */
export function SettingsFooter({ status, children }: { status: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-band">
      <span className="font-sans text-[13px] font-medium text-ink" aria-live="polite">
        {status}
      </span>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

/**
 * The page's toggle: ink when on, not flame. Orange is kept for the one
 * primary action a view has, and a column of switches is not that.
 */
export function InkSwitch({ className, ...props }: React.ComponentProps<typeof Switch>) {
  return (
    <Switch
      className={cn('data-[state=checked]:bg-ink data-[state=checked]:border-ink', className)}
      {...props}
    />
  )
}

/** The "[YOU]" bracketed mono label that heads each sub-nav group. */
export function GroupLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('font-mono text-[10px] uppercase tracking-[0.16em] text-ink-warm', className)}>
      [{children}]
    </span>
  )
}

/** "IG": the initials disc the design uses where a photo would go. */
export function InitialsDisc({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 inline-flex items-center justify-center rounded-full bg-flame-tint border border-flame/20 font-mono font-semibold text-flame',
        className,
      )}
    >
      {initials}
    </span>
  )
}
