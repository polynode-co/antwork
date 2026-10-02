'use client'

import React from 'react'
import { cn } from '@/lib/utils'

/**
 * One of the two things a workspace has to wire up, in its own frame.
 *
 * The page used to be two `SectionHeading`s over two bare surfaces, which read
 * as two lists on one page rather than as step one and step two of a sequence
 * someone is part-way through. A numbered card with its own head says where you
 * are without a wizard on top of it — which matters because this is where a
 * brand-new account lands after signup.
 *
 * `status` is the right-hand slot: whether the step is waiting, listening, or
 * already satisfied. It is a node rather than a string because step one shows a
 * live pill and step two shows a price note, and neither is the other's shape.
 */
export function StepCard({
  step,
  title,
  description,
  status,
  children,
  footer,
  id,
}: {
  /** Rendered as `01`, `02`. Zero-padded here so callers pass a number. */
  step: number
  title: string
  description: string
  status?: React.ReactNode
  children: React.ReactNode
  /** Full-bleed strip under the body, above the card's bottom edge. */
  footer?: React.ReactNode
  /** Anchor for in-page links, e.g. the activation checklist's "Connect". */
  id?: string
}) {
  return (
    <div id={id} className="w-full scroll-mt-4 flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-5 px-5 sm:px-[22px] py-4 bg-flame-tint border-b-[1.5px] border-ink">
        <div className="flex items-center gap-4">
          <span className="font-ibm-plex text-[22px] leading-[22px] font-bold text-flame shrink-0 tabular-nums">
            {String(step).padStart(2, '0')}
          </span>
          <div className="flex flex-col gap-[3px] min-w-0">
            <h2 className="font-sans text-[16px] font-semibold text-ink">{title}</h2>
            <p className="font-sans text-[13px] leading-[1.45] text-ink-soft">{description}</p>
          </div>
        </div>
        {status && <div className="shrink-0">{status}</div>}
      </div>

      <div className="px-5 sm:px-[22px] py-5 sm:py-[22px]">{children}</div>

      {footer}
    </div>
  )
}

/**
 * The live state of a step, as a bordered pill.
 *
 * `tone` is deliberately not a colour name: "the step is working on it" and
 * "the step is done" are the two states this page has, and naming them that way
 * stops a third caller inventing a fourth colour.
 */
export function StepPill({
  icon: Icon,
  label,
  tone = 'pending',
  spin,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  tone?: 'pending' | 'done'
  spin?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 px-[13px] py-2 rounded-[3px] border-[1.5px] border-ink',
        tone === 'done' ? 'bg-flame text-white' : 'bg-paper text-ink',
      )}
    >
      <Icon
        className={cn(
          'w-[13px] h-[13px] shrink-0',
          tone === 'done' ? 'text-white' : 'text-flame',
          spin && 'animate-spin',
        )}
      />
      <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase whitespace-nowrap">
        {label}
      </span>
    </span>
  )
}
