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
export function PhoneStickyBar({ children, revealAfter }: { children: React.ReactNode; revealAfter?: string }) {
  const bar = useRef<HTMLDivElement>(null)
  const [onFooter, setOnFooter] = useState(false)
  // With `revealAfter` (an element id), the bar stays out of sight while that
  // element is on screen: the dot-field hero already shows the same button in
  // the middle of the first viewport, and two of them would compete.
  const [hidden, setHidden] = useState(Boolean(revealAfter))

  useEffect(() => {
    if (!revealAfter) return
    const el = document.getElementById(revealAfter)
    if (!el || typeof IntersectionObserver === 'undefined') {
      // Nothing to wait for: show the bar on the next frame.
      const frame = requestAnimationFrame(() => setHidden(false))
      return () => cancelAnimationFrame(frame)
    }
    const observer = new IntersectionObserver(([entry]) => setHidden(entry.isIntersecting))
    observer.observe(el)
    return () => observer.disconnect()
  }, [revealAfter])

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
        'group/bar md:hidden fixed inset-x-0 bottom-0 z-40 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t transition-[colors,transform] duration-200',
        onFooter ? 'bg-[#292824] border-white/10' : 'bg-paper/95 backdrop-blur border-rule',
        hidden && 'translate-y-full pointer-events-none'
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
