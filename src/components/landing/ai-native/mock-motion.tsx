'use client'

import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Looping motion for the landing page's mock UI.
 *
 * Each scope plays its entrance, holds the finished picture, fades out and
 * plays again, indefinitely, for as long as it is on screen. Phases:
 *
 * - `static`: what the server renders and what runs without JavaScript or with
 *   reduced motion. Every element at its final position, so the picture is
 *   complete before hydration and for anyone whose script never arrives.
 * - `armed`: start positions (hidden, offset, collapsed), transitions off.
 * - `play`: each `Reveal` transitions to its final state after its own delay.
 * - `exit`: the whole scope fades out, then it re-arms and plays again.
 *
 * The loop is a chain of timeouts, one pending at a time, and it only runs
 * while the scope is at least partly in view and the tab is visible. Leaving
 * the viewport or hiding the tab cancels the pending step and snaps to the
 * finished picture; coming back starts a new cycle. A scope on screen at mount
 * shows the finished picture first and starts looping after one hold, so the
 * page never loads with holes in it.
 *
 * Deliberately no requestAnimationFrame: it never fires in a background tab,
 * which once left every mock blank until the tab was focused. The short
 * `ARM_MS` gap between `armed` and `play` is what lets the start state paint.
 */

type Phase = 'static' | 'armed' | 'play' | 'exit'

const PhaseContext = createContext<Phase>('static')

/** Finished picture on screen before the fade-out. */
const HOLD_MS = 2600
/** Fade-out of the whole scope. */
const EXIT_MS = 380
/** Time in `armed` so the start state paints before `play`. */
const ARM_MS = 60

export function MotionScope({
  children,
  className,
  cycleMs,
}: {
  children: React.ReactNode
  className?: string
  /** When the last Reveal in this scope finishes, measured from `play`. */
  cycleMs: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>('static')

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    let timer: ReturnType<typeof setTimeout> | undefined
    let inView = false
    const after = (ms: number, fn: () => void) => {
      clearTimeout(timer)
      timer = setTimeout(fn, ms)
    }
    const running = () => inView && document.visibilityState === 'visible'

    const playCycle = () => {
      if (!running()) return
      setPhase('armed')
      after(ARM_MS, () => {
        setPhase('play')
        after(cycleMs + HOLD_MS, exitThenReplay)
      })
    }
    const exitThenReplay = () => {
      if (!running()) return
      setPhase('exit')
      after(EXIT_MS, playCycle)
    }
    const pause = () => {
      clearTimeout(timer)
      setPhase('static')
    }
    const resume = (fresh: boolean) => {
      if (!running()) return
      // Entering from off screen plays at once. Already showing (first load,
      // or back to a visible tab) holds the picture first, then loops.
      if (fresh) playCycle()
      else after(HOLD_MS, exitThenReplay)
    }

    // Below the fold at mount: armed, so its first appearance is an entrance.
    const belowFold = el.getBoundingClientRect().top >= window.innerHeight * 0.9
    if (belowFold) setPhase('armed')

    let firstEntry = true
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.some(e => e.isIntersecting)
        if (visible === inView) return
        inView = visible
        if (visible) {
          resume(firstEntry ? belowFold : true)
          firstEntry = false
        } else {
          pause()
        }
      },
      { threshold: 0.35 },
    )
    observer.observe(el)

    const onVisibility = () => (document.visibilityState === 'visible' ? resume(false) : pause())
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [cycleMs])

  return (
    <PhaseContext.Provider value={phase}>
      <div
        ref={ref}
        className={className}
        style={
          phase === 'exit'
            ? { opacity: 0, transition: `opacity ${EXIT_MS}ms ease` }
            : undefined
        }
      >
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
  } else if (phase === 'play' || phase === 'exit') {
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
