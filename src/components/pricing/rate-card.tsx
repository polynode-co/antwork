import React from 'react'

/**
 * The rate card, and the table of what every account includes.
 *
 * Both are the same device: a labelled section, then rows of
 * name / detail / right-aligned value. It exists because a calculator alone
 * answers "what will I pay" without ever answering "what is the rule" — and a
 * visitor who cannot restate the rule from memory does not trust the number.
 *
 * Deliberately NOT a plan-comparison grid. There is one price and one feature
 * set, so a column per tier would be two identical columns.
 */

const ROW = 'flex items-baseline justify-between gap-6 py-4 border-t border-[#EAE7E0]'

export function RateSection({
  label,
  caption,
  children,
}: {
  label: string
  caption?: string
  children: React.ReactNode
}) {
  return (
    <section className="w-full flex flex-col">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pb-1">
        <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777] uppercase">
          {label}
        </span>
        {caption && (
          <span className="font-mono text-[11px] text-[#9A948C]">· {caption}</span>
        )}
      </div>
      {children}
    </section>
  )
}

export function RateRow({
  name,
  quantity,
  detail,
  value,
  emphasis,
}: {
  name: string
  /** The "× 2" chip. Present only where the tier is a fixed, countable block. */
  quantity?: string
  detail?: string
  value: string
  /** Free is the row people are scanning for, so it gets the accent. */
  emphasis?: boolean
}) {
  return (
    <div className={ROW}>
      <div className="flex flex-col gap-1 min-w-0">
        <span className="flex items-baseline gap-2 flex-wrap">
          <span className="font-mono text-[14px] font-semibold text-[#1A1A1A]">{name}</span>
          {quantity && (
            <span className="font-mono text-[11px] text-[#9A948C]">{quantity}</span>
          )}
        </span>
        {detail && (
          <span className="font-sans text-[12.5px] leading-[1.5] text-[#777777]">{detail}</span>
        )}
      </div>
      <span
        className={`font-mono text-[14px] shrink-0 tabular-nums ${
          emphasis ? 'font-bold text-[#FF6D1F]' : 'font-semibold text-[#1A1A1A]'
        }`}
      >
        {value}
      </span>
    </div>
  )
}
