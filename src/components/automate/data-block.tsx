'use client'

import React from 'react'
import { cn } from '@/lib/utils'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import type { DataBlockView } from '@/lib/automate-data-block'

/**
 * The counter under the hero's button on the `/automate` pages that carry the
 * original-data block: the last 30 days' total, weekly micro bars beside it,
 * and a short caption below ("videos, last 30 days"). Hovering, focusing or
 * tapping a bar swaps the counter and caption to that week; leaving restores
 * the total. Design: "FINAL C · caption below" in antwork.pen (#258).
 *
 * Fires `automate_data_block_viewed` with `page` once, when it is first seen.
 */
export function DataBlock({ view, page }: { view: DataBlockView; page: string }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [active, setActive] = React.useState<number | null>(null)

  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        trackEvent(EVENTS.AUTOMATE_DATA_BLOCK_VIEWED, { page })
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [page])

  const max = Math.max(...view.weeks.map((w) => w.posts), 1)
  const last = view.weeks.length - 1
  const shown = active === null ? null : view.weeks[active]

  return (
    <div ref={ref} title={view.source} className="flex flex-col items-center gap-1.5 md:gap-2 pt-0.5">
      <span className="sr-only">{`${view.total} ${view.caption}. ${view.source}`}</span>
      <div className="flex items-end gap-2.5 md:gap-3" onMouseLeave={() => setActive(null)}>
        <span
          aria-hidden="true"
          className="font-ibm-plex text-[22px] md:text-[26px] font-light tracking-[-0.5px] leading-none text-ink tabular-nums"
        >
          {shown ? shown.value : view.total}
        </span>
        <span className="flex items-end gap-[3px] md:gap-1 h-5 md:h-6" role="group" aria-label={view.caption}>
          {view.weeks.map((w, i) => (
            <button
              key={i}
              type="button"
              aria-label={w.label}
              aria-pressed={active === i}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive((a) => (a === i ? null : i))}
              className="relative h-full w-[8px] md:w-[10px] flex items-end cursor-default focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink-muted rounded-[1px]"
            >
              {/* The tap target is the full column; the bar is its height. */}
              <span
                aria-hidden="true"
                className={cn(
                  'block w-full rounded-[1px] transition-colors',
                  active === null ? (i === last ? 'bg-ink' : 'bg-[#C9C3B8]') : active === i ? 'bg-ink' : 'bg-[#E3DED4]'
                )}
                style={{ height: `${Math.max(8, Math.round((w.posts / max) * 100))}%` }}
              />
            </button>
          ))}
        </span>
      </div>
      <span aria-hidden="true" className="font-mono text-[10.5px] md:text-[11px] leading-none text-ink-muted">
        {shown ? shown.caption : view.caption}
      </span>
    </div>
  )
}
