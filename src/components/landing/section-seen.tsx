'use client'

import React from 'react'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'

/**
 * A zero-height marker that fires `landing_section_viewed` the first time it
 * enters the viewport. On the landing it measures how many visitors reach
 * pricing and the FAQ, the number the v4 redesign was built to move.
 */
export function SectionSeen({ section }: { section: 'pricing' | 'open_source' | 'faq' }) {
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        trackEvent(EVENTS.LANDING_SECTION_VIEWED, { section })
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [section])

  return <div ref={ref} aria-hidden className="h-px w-full" />
}
