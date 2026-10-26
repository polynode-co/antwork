'use client'

import React from 'react'
import { cn } from '@/lib/utils'

/**
 * Screens that play out like a live chat.
 *
 * A `RevealScope` watches itself enter the viewport. Inside it, each `Appear`
 * fades up at its own step and each `Typed` types its text, so a chat, a
 * terminal or a table builds line by line. Leaving the viewport resets the
 * scope, so scrolling back up or down plays it again.
 *
 * Everything keeps its space while hidden (opacity, not mount), so a screen
 * never changes height as it plays. With reduced motion it is all there at once.
 */
type Scope = { active: boolean; step: number; reduced: boolean }

/**
 * How much faster than written every screen plays. The timelines are written
 * at a readable pace; this compresses them so each one makes its point within
 * about three seconds of scrolling in.
 */
const PLAYBACK_RATE = 2.5
const RevealContext = React.createContext<Scope>({ active: true, step: 0, reduced: true })

function useReducedMotion() {
  const [reduced, setReduced] = React.useState(false)
  React.useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!mq) return
    setReduced(mq.matches)
    const on = () => setReduced(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return reduced
}

export function RevealScope({
  children,
  className,
  step = 420,
}: {
  children: React.ReactNode
  className?: string
  /** Milliseconds between one `Appear` index and the next. */
  step?: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [active, setActive] = React.useState(false)
  const reduced = useReducedMotion()

  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setActive(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        // In once a third of it shows; out only once it has left entirely, so
        // a screen half off the edge does not restart under the reader.
        if (entry.intersectionRatio >= 0.3) setActive(true)
        else if (!entry.isIntersecting) setActive(false)
      },
      { threshold: [0, 0.3] }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const value = React.useMemo(() => ({ active: active || reduced, step, reduced }), [active, step, reduced])
  return (
    <div ref={ref} className={className}>
      <RevealContext.Provider value={value}>{children}</RevealContext.Provider>
    </div>
  )
}

/** Fades up at step `i` of the surrounding scope. */
export function Appear({
  i,
  children,
  className,
  as: Tag = 'div',
}: {
  i: number
  children?: React.ReactNode
  className?: string
  as?: 'div' | 'span' | 'p' | 'li'
}) {
  const { active, step, reduced } = React.useContext(RevealContext)
  return (
    <Tag
      className={cn(
        !reduced && 'transition-[opacity,transform] duration-500 ease-out',
        active ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0',
        className
      )}
      style={{ transitionDelay: active && !reduced ? `${(i * step) / PLAYBACK_RATE}ms` : '0ms' }}
    >
      {children}
    </Tag>
  )
}

/**
 * Types `text` from step `i`. The full text is laid out underneath in
 * transparent ink, so the box is already its final size while it types.
 */
export function Typed({ i, text, className, speed = 22 }: { i: number; text: string; className?: string; speed?: number }) {
  const { active, step, reduced } = React.useContext(RevealContext)
  const [shown, setShown] = React.useState(0)

  React.useEffect(() => {
    if (reduced) {
      setShown(text.length)
      return
    }
    if (!active) {
      setShown(0)
      return
    }
    let interval: number | undefined
    const start = window.setTimeout(() => {
      interval = window.setInterval(() => {
        setShown((n) => {
          if (n >= text.length) {
            window.clearInterval(interval)
            return n
          }
          return n + 1
        })
      }, speed / PLAYBACK_RATE)
    }, (i * step) / PLAYBACK_RATE)
    return () => {
      window.clearTimeout(start)
      if (interval) window.clearInterval(interval)
    }
  }, [active, reduced, text, i, step, speed])

  const typing = shown > 0 && shown < text.length
  return (
    <span className={cn('relative block', className)}>
      <span className="invisible" aria-hidden>
        {text}
      </span>
      <span className="absolute inset-0" aria-hidden>
        {text.slice(0, shown)}
        {typing && <span className="ml-px inline-block h-[1em] w-[2px] translate-y-[2px] bg-current opacity-70" aria-hidden />}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  )
}

/**
 * Milliseconds since the surrounding scope came into view, capped at `end`;
 * back to 0 once it has left, and `end` straight away with reduced motion.
 * For screens that mount things as they happen, like a chat whose new
 * messages push the old ones up. `speed` plays this screen faster than
 * the others, on top of `PLAYBACK_RATE`.
 */
export function useScopeClock(end: number, speed = 1) {
  const { active, reduced } = React.useContext(RevealContext)
  const [t, setT] = React.useState(0)
  React.useEffect(() => {
    if (reduced) return
    if (!active) {
      setT(0)
      return
    }
    const start = performance.now()
    const id = window.setInterval(() => {
      const ms = performance.now() - start
      const rate = PLAYBACK_RATE * speed
      setT(Math.min(ms * rate, end))
      if (ms * rate >= end) window.clearInterval(id)
    }, 40)
    return () => window.clearInterval(id)
  }, [active, reduced, end, speed])
  return reduced ? end : t
}

/** The part of `text` typed by time `t`, typing from `from` at `speed` ms a character. */
export function typedAt(text: string, t: number, from: number, speed = 16) {
  return text.slice(0, Math.max(0, Math.floor((t - from) / speed)))
}

/**
 * A message the user sends in one of the chat screens: typed into the box
 * from `at`, then the send button pressed, then it joins the conversation.
 */
export type Outgoing = { text: string; at: number; speed?: number }

const SEND_PRESS_MS = 450

/** When the text is fully typed, and when it lands in the conversation. */
export function sendTimes(m: Outgoing) {
  const typed = m.at + m.text.length * (m.speed ?? 18)
  return { typed, sent: typed + SEND_PRESS_MS }
}

/** What the input box holds at `t`, and whether the send button is down. */
export function composerAt(t: number, messages: Outgoing[]) {
  for (const m of messages) {
    const { typed, sent } = sendTimes(m)
    if (t >= m.at && t < sent) return { text: typedAt(m.text, t, m.at, m.speed ?? 18), pressing: t >= typed, message: m }
  }
  return null
}
