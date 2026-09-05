'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'

export interface SliderItem {
  name: string
  /** Public path to the logo art. Rendered square, sized in `em` off the headline. */
  logo: string
  /** White-on-transparent art, flattened to black — same treatment the install grid gives it. */
  invert?: boolean
  /** The logo is the wordmark (X): render it alone, a little larger, and skip the name. */
  logoOnly?: boolean
}

/** How long one swap takes. The interval leaves the word at rest well beyond this. */
const SWAP_MS = 750
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * Every face is the same fixed height so the box never changes size
 * vertically, and the vertical drift below has something to be clipped by.
 */
const FACE_CLASS =
  'flex h-[1.22em] items-center gap-[0.22em] whitespace-nowrap leading-none'

/**
 * Roughly how wide a face is, in characters. The logo counts for about one.
 * Only used to pick the median face — the one the line is centred on — so
 * "roughly" is enough; nothing is positioned off this number.
 */
const faceChars = (item: SliderItem) => (item.logoOnly ? 0 : item.name.length) + 1.2

function Face({ item }: { item: SliderItem }) {
  // A lone mark gets cap-height-plus: at the size that sits beside a name it
  // reads as an icon, and here it has to read as the word.
  const size = item.logoOnly ? 'h-[0.82em] w-[0.82em]' : 'h-[0.72em] w-[0.72em]'
  return (
    <>
      <Image
        src={item.logo}
        alt=""
        width={80}
        height={80}
        unoptimized
        // Every face is above the fold and one of them is mid-swap within two
        // seconds, so lazy-loading would show a gap where a logo should be.
        loading="eager"
        className={`${size} shrink-0 object-contain ${item.invert ? 'brightness-0' : ''}`}
      />
      {!item.logoOnly && <span>{item.name}</span>}
    </>
  )
}

/**
 * A word that swaps: logo + name, cross-fading with a short vertical drift.
 *
 * The box the line is laid out around is the width of the *median* face,
 * not the widest. Faces are absolutely positioned at its left edge, so a
 * wide one runs past the box to the right and a short one stops early —
 * the line is centred on a typical word, nothing moves when the word
 * changes, and the one-off extremes (Instagram, X) read as a long or short
 * line in a centred paragraph rather than as a hole. Sizing the box off
 * the widest face instead centred the slack, which on the X frame put the
 * mark a third of the line away from "Manage".
 *
 * The incoming face rises in from just below centre while the outgoing one
 * lifts out above it. `clip-path` clips top and bottom only: `overflow`
 * would also clip the faces that are wider than the box.
 *
 * Decoration only — the caller keeps the real sentence in the document for
 * screen readers and crawlers and `aria-hidden`s this.
 */
export function WordSlider({
  items,
  intervalMs = 2600,
  delayMs = 0,
}: {
  items: SliderItem[]
  intervalMs?: number
  /** Offsets the first swap, so two sliders on the page don't flip in lockstep. */
  delayMs?: number
}) {
  const [index, setIndex] = useState(0)
  const [reduced, setReduced] = useState(false)

  const anchor = useMemo(() => {
    const sorted = [...items].sort((a, b) => faceChars(a) - faceChars(b))
    return sorted[Math.floor(sorted.length / 2)]
  }, [items])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (reduced || items.length < 2) return
    const advance = () => setIndex((i) => (i + 1) % items.length)
    let interval: ReturnType<typeof setInterval> | undefined
    const kickoff = setTimeout(() => {
      advance()
      interval = setInterval(advance, intervalMs)
    }, delayMs + intervalMs)
    return () => {
      clearTimeout(kickoff)
      if (interval) clearInterval(interval)
    }
  }, [reduced, items.length, intervalMs, delayMs])

  if (!items.length) return null

  // The face that just left keeps drifting upward as it fades; every other
  // hidden face waits below centre, ready to rise. A face moving from
  // "leaving" back to "waiting" does so at zero opacity, so the direction
  // change is never seen.
  const leaving = (index - 1 + items.length) % items.length

  return (
    <span className="relative flex" style={{ clipPath: 'inset(0 -100vw 0 0)' }}>
      {/* In flow and invisible: this is what gives the box its width. */}
      <span className={`${FACE_CLASS} invisible`}>
        <Face item={anchor} />
      </span>

      {items.map((item, i) => {
        const active = i === index
        const shift = active ? 0 : i === leaving ? -45 : 45
        return (
          <span
            key={item.name}
            className={`${FACE_CLASS} absolute left-0 top-0 w-max`}
            style={{
              opacity: active ? 1 : 0,
              transform: `translateY(${shift}%)`,
              transition: reduced
                ? 'none'
                : `opacity ${SWAP_MS}ms ${EASE}, transform ${SWAP_MS}ms ${EASE}`,
            }}
          >
            <Face item={item} />
          </span>
        )
      })}
    </span>
  )
}
