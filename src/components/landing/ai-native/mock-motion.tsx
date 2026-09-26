'use client'

import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Scroll-triggered motion for the landing page's mock UI.
 *
 * Three states, and the order matters:
 *
 * - `static`: what the server renders and what runs without JavaScript. Every
 *   element is at its final position, so the picture is complete before
 *   hydration and for anyone whose script never arrives.
 * - `armed`: set on mount, only for a scope that is still below the fold and
 *   only when the visitor has not asked for reduced motion. Elements move to
 *   their start state (hidden, offset, collapsed) with transitions off. Doing
 *   this after mount, never on the server, is what keeps the page from
 *   rendering with holes in it.
 * - `play`: set once the scope is a third of the way into view. Each `Reveal`
 *   transitions to its final state after its own delay. It plays once.
 *
 * A scope already on screen at mount stays `static`: animating something the
 * reader is looking at is a flash, not an entrance.
 */

type Phase = 'static' | 'armed' | 'play'

const PhaseContext = createContext<Phase>('static')

export function MotionScope({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('static')

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const rect = el.getBoundingClientRect()
    if (rect.top < window.innerHeight * 0.9) return

    setPhase('armed')
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(e => e.isIntersecting)) {
          // Straight to `play`, no requestAnimationFrame. The start state was
          // painted at mount, long before the scope scrolled in, so there is no
          // frame to wait for, and rAF never fires in a background tab: an
          // earlier version left every mock blank there until the tab was
          // focused.
          setPhase('play')
          observer.disconnect()
        }
      },
      { threshold: 0.35 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <PhaseContext.Provider value={phase}>
      <div ref={ref} className={className}>
        {children}
      </div>
    </PhaseContext.Provider>
  )
}

type Variant = 'rise' | 'pop' | 'slide' | 'grow' | 'shake'

const START: Record<Variant, React.CSSProperties> = {
  rise: { opacity: 0, transform: 'translateY(8px)' },
  pop: { opacity: 0, transform: 'translateY(6px) scale(0.96)' },
  slide: { opacity: 0, transform: 'translateX(-12px)' },
  // Width is set by the caller; scaling from the left edge draws it in.
  grow: { transform: 'scaleX(0)' },
  shake: { opacity: 0, transform: 'translateX(6px)' },
}

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

/**
 * One element's entrance. `as` defaults to a block `div`; pass `span` inside
 * text flow. `delay` is milliseconds after the scope starts playing.
 */
export function Reveal({
  children,
  delay = 0,
  variant = 'rise',
  duration = 480,
  as: Tag = 'div',
  className,
  style,
}: {
  children?: React.ReactNode
  delay?: number
  variant?: Variant
  duration?: number
  as?: 'div' | 'span'
  className?: string
  style?: React.CSSProperties
}) {
  const phase = useContext(PhaseContext)

  let motion: React.CSSProperties = {}
  if (phase === 'armed') {
    motion = { ...START[variant], transition: 'none' }
  } else if (phase === 'play') {
    motion = {
      opacity: 1,
      transform: 'none',
      transition: `opacity ${duration}ms ${EASE} ${delay}ms, transform ${duration}ms ${EASE} ${delay}ms`,
      // The shake settles past its mark once, a nudge rather than a wobble.
      ...(variant === 'shake' ? { animation: `mock-nudge 420ms ${EASE} ${delay + duration}ms 1` } : null),
    }
  }

  return (
    <Tag
      className={cn(variant === 'grow' && 'origin-left', className)}
      style={{ ...style, ...motion }}
    >
      {children}
    </Tag>
  )
}
