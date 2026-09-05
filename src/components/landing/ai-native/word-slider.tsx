'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'

export interface SliderItem {
  name: string
  /** Public path to the logo art. Rendered square, sized in `em` off the headline. */
  logo: string
  /** White-on-transparent art, flattened to black — same treatment the install grid gives it. */
  invert?: boolean
}

/** Roll duration. Doubles as how long we wait before the silent rewind. */
const ROLL_MS = 520

/**
 * Every face is the same fixed height so the column can be moved by a flat
 * percentage of its own height, and so the clipped box never changes size
 * vertically as words swap.
 */
const FACE_CLASS =
  'flex h-[1.22em] shrink-0 items-center gap-[0.22em] whitespace-nowrap leading-none'

function Face({ item }: { item: SliderItem }) {
  return (
    <>
      <Image
        src={item.logo}
        alt=""
        width={80}
        height={80}
        unoptimized
        // Every face is above the fold and one of them is mid-roll within two
        // seconds, so lazy-loading would show a gap where a logo should be.
        loading="eager"
        className={`h-[0.72em] w-[0.72em] shrink-0 object-contain ${
          item.invert ? 'brightness-0' : ''
        }`}
      />
      <span>{item.name}</span>
    </>
  )
}

/**
 * A word that rolls: logo + name, swapped on a timer inside a clipped box that
 * animates its width to the incoming word so the line re-centres smoothly
 * instead of snapping.
 *
 * Decoration only — the caller is expected to keep the real sentence in the
 * document for screen readers and crawlers and to `aria-hidden` this.
 */
export function WordSlider({
  items,
  intervalMs = 2400,
  delayMs = 0,
}: {
  items: SliderItem[]
  intervalMs?: number
  /** Offsets the first swap, so two sliders on the page don't flip in lockstep. */
  delayMs?: number
}) {
  // The first face repeats at the end so last→first keeps rolling forward; the
  // transform is then rewound to 0 with transitions off, which is invisible
  // because the two faces are identical.
  const faces = useMemo(() => (items.length ? [...items, items[0]] : []), [items])

  const [index, setIndex] = useState(0)
  const [rolling, setRolling] = useState(true)
  const [widths, setWidths] = useState<number[] | null>(null)
  const [reduced, setReduced] = useState(false)
  const faceRefs = useRef<(HTMLSpanElement | null)[]>([])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Measured widths drive the box. Re-measured on font load and whenever a face
  // resizes, which is how the headline's responsive font-size reaches us.
  useEffect(() => {
    const measure = () => {
      const next = faceRefs.current.map((el) => el?.getBoundingClientRect().width ?? 0)
      setWidths((prev) =>
        prev &&
        prev.length === next.length &&
        prev.every((w, i) => Math.abs(w - next[i]) < 0.5)
          ? prev
          : next
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    faceRefs.current.forEach((el) => el && observer.observe(el))
    document.fonts?.ready.then(measure).catch(() => {
      // error-reporting: log-only — if the font set never settles we keep the
      // widths measured with the fallback face, which is off by a few pixels
      // on a decorative headline and nothing else.
    })
    return () => observer.disconnect()
  }, [faces])

  useEffect(() => {
    if (reduced || items.length < 2) return
    let interval: ReturnType<typeof setInterval> | undefined
    const kickoff = setTimeout(() => {
      setIndex((i) => i + 1)
      interval = setInterval(() => setIndex((i) => i + 1), intervalMs)
    }, delayMs + intervalMs)
    return () => {
      clearTimeout(kickoff)
      if (interval) clearInterval(interval)
    }
  }, [reduced, items.length, intervalMs, delayMs])

  // Landed on the duplicated face → rewind to the real one without animating.
  useEffect(() => {
    if (index !== items.length) return
    const id = setTimeout(() => {
      setRolling(false)
      setIndex(0)
    }, ROLL_MS)
    return () => clearTimeout(id)
  }, [index, items.length])

  // Two frames, so the rewound transform is painted before transitions return.
  useEffect(() => {
    if (rolling) return
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setRolling(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [rolling])

  if (!faces.length) return null

  const width = widths?.[index]

  return (
    <span
      className="relative inline-flex overflow-hidden align-middle transition-[width] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={width ? { width } : undefined}
    >
      {/* In flow but invisible: gives the box a correct width before JS has
          measured anything, so the headline never paints at zero width. */}
      <span className={`${FACE_CLASS} invisible`} aria-hidden="true">
        <Face item={faces[index] ?? faces[0]} />
      </span>

      <span
        aria-hidden="true"
        className="absolute left-0 top-0 flex w-max flex-col items-start"
        style={{
          transform: `translateY(-${(index * 100) / faces.length}%)`,
          transition: rolling
            ? `transform ${ROLL_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
            : 'none',
        }}
      >
        {faces.map((item, i) => (
          <span
            key={`${item.name}-${i}`}
            ref={(el) => {
              faceRefs.current[i] = el
            }}
            className={FACE_CLASS}
          >
            <Face item={item} />
          </span>
        ))}
      </span>
    </span>
  )
}
