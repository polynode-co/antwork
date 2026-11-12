'use client'

import { cn } from '@/lib/utils'

export interface TimelineEvent {
  key: string
  label: string
  /** A second line: who, or what the platform answered. */
  sub?: string | null
  /** The time on the right, already formatted ("TUE 10 · 09:12"). */
  at: string | null
  /** `future`: still to come (a hollow dot); `active`: where the post is now. */
  tone?: 'done' | 'active' | 'failed' | 'future'
}

/**
 * The post's history as a list of rows, Pencil `o8CNN`: a dot, what happened,
 * the time on the right. An event with no readable time keeps its row and
 * leaves the time blank rather than drawing a stand-in date.
 */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  return (
    <ol className="flex flex-col gap-3 px-4 py-3.5 bg-white border border-rule rounded-[6px]">
      {events.map((e) => (
        <li key={e.key} className="flex items-start gap-3">
          <span
            aria-hidden
            className={cn(
              'mt-[5px] w-[7px] h-[7px] shrink-0 rounded-full',
              e.tone === 'failed' ? 'bg-danger'
              : e.tone === 'active' ? 'bg-flame'
              : e.tone === 'future' ? 'border border-rule-strong bg-white'
              : 'bg-rule-strong'
            )}
          />
          <span className="flex-1 min-w-0 flex flex-col">
            <span
              className={cn(
                'font-sans text-[13px] leading-[18px]',
                e.tone === 'failed' ? 'font-medium text-danger'
                : e.tone === 'active' ? 'font-semibold text-ink'
                : e.tone === 'future' ? 'text-ink-soft'
                : 'text-ink'
              )}
            >
              {e.label}
            </span>
            {e.sub && <span className="font-sans text-[11.5px] leading-4 text-ink-muted">{e.sub}</span>}
          </span>
          {e.at && (
            <span className="shrink-0 pt-px font-mono text-[10.5px] uppercase tracking-[0.04em] text-ink-muted tabular-nums">
              {e.at}
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}
