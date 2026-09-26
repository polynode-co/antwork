'use client'

import { useEffect, useRef, type ReactNode } from 'react'

// Sketches the "Who it is for" illustrations in the first time the row scrolls
// into view. All it does is move data-who from "armed" to "play"; the drawing is
// CSS. Server HTML carries no data-who, so without JS, or with reduced motion,
// the art is simply there, finished.
export function WhoDrawIn({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    el.dataset.who = 'armed'
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.dataset.who = 'play'
          observer.disconnect()
        }
      },
      { threshold: 0.3 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className={`who-motion ${className ?? ''}`}>
      {children}
    </div>
  )
}
