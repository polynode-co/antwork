'use client'

import React, { useEffect, useRef } from 'react'

/**
 * The dot-field hero's `<section>`. It marks itself `data-paused="true"` while
 * it is off screen, and the ripple's `group-data-[paused=true]/hero` rule
 * pauses the animation there, so a scrolled-past hero costs nothing.
 */
export function HeroMotionSection({
  id,
  className,
  style,
  children,
}: {
  id?: string
  className?: string
  style?: React.CSSProperties
  children: React.ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => {
      el.dataset.paused = entry.isIntersecting ? 'false' : 'true'
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <section ref={ref} id={id} className={className} style={style}>
      {children}
    </section>
  )
}
