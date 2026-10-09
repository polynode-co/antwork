'use client'

import { cn } from '@/lib/utils'

export interface TimelineEvent {
  key: string
  label: string
  meta: string | null
  tone?: 'done' | 'active' | 'failed'
}

/**
 * The post's history as a rail. Events without a readable date are dropped
 * rather than drawn with a stand-in, except a failure, whose fact matters more
 * than its time.
 */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  const shown = events.filter((e) => e.meta || e.tone === 'failed')
  return (
    <ol className="flex flex-col">
      {shown.map((e, i) => {
        const last = i === shown.length - 1
        const big = e.tone === 'active' || e.tone === 'failed'
        return (
          <li key={e.key} className="flex gap-3">
            <span className="w-3.5 shrink-0 flex flex-col items-center pt-[3px]">
              <span
                className={cn(
                  'shrink-0 rounded-full border-[1.5px]',
                  big ? 'w-3 h-3' : 'w-[9px] h-[9px]',
                  e.tone === 'failed' ? 'bg-danger border-danger'
                  : e.tone === 'active' ? 'bg-flame border-flame'
                  : 'bg-paper border-[#D8D3C9]'
                )}
              />
              {!last && <span className="flex-1 w-[1.5px] bg-[#D8D3C9]" />}
            </span>
            <span className={cn('flex-1 min-w-0 flex flex-col gap-0.5', !last && 'pb-3.5')}>
              <span
                className={cn(
                  'font-sans text-[13px]',
                  e.tone === 'failed' ? 'font-semibold text-danger' : e.tone === 'active' ? 'font-semibold text-ink' : 'font-medium text-ink'
                )}
              >
                {e.label}
              </span>
              {e.meta && <span className="font-mono text-[10.5px] text-ink-muted tabular-nums">{e.meta}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
