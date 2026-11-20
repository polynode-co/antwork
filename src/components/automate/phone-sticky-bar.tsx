'use client'

import React, { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * The phone's primary action, pinned to the bottom of the viewport so it stays
 * in reach while the reader scrolls. Phones only (below Tailwind `md`, the
 * breakpoint the hero card switches at). Every /automate hub and leaf page
 * has one; see `phoneBarFor` in `src/lib/automate-setup.ts`.
 *
 * Over the dark site footer it takes the footer's colour, and gives it back on
 * the way up. A paper strip floating on the footer read as a cut through it
 * (2026-10-24).
 */
export function PhoneStickyBar({ children }: { children: React.ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  const [onFooter, setOnFooter] = useState(false)

  useEffect(() => {
    const footers = document.querySelectorAll('footer')
    const footer = footers[footers.length - 1]
    if (!footer || !bar.current || typeof IntersectionObserver === 'undefined') return
    // The bar covers the bottom of the viewport, so the footer reaches it when
    // its top crosses the bar's top edge, not the window's.
    const observer = new IntersectionObserver(
      ([entry]) => setOnFooter(entry.isIntersecting),
      { rootMargin: `0px 0px -${bar.current.offsetHeight}px 0px` }
    )
    observer.observe(footer)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={bar}
      // Text a child draws on the bar itself (the handoff fallback line) reads
      // this to stay legible on the footer's colour.
      data-surface={onFooter ? 'dark' : 'light'}
      className={cn(
        'group/bar md:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t transition-colors duration-200',
        onFooter ? 'bg-[#292824] border-white/10' : 'bg-paper/95 backdrop-blur border-rule'
      )}
    >
      {children}
    </div>
  )
}

/** Room at the end of the page for the bar, so it never covers the footer. */
export function PhoneStickyBarSpacer() {
  return <div aria-hidden="true" className="h-[84px] md:hidden" />
}
