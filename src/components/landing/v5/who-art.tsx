'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { WHO_ART, type WhoArtName } from './who-art-svgs'

/**
 * One "Who it's for" illustration, inline so its parts move: an entrance the
 * first time it scrolls into view, then a gentle loop while its tile is
 * hovered (the tile carries `group`). The motion is CSS in `globals.css`
 * under "Who it's for illustrations", inside `prefers-reduced-motion:
 * no-preference`, so a reader who asked for less motion sees it still.
 */
export function WhoArt({ name, className }: { name: WhoArtName; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [play, setPlay] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setPlay(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPlay(true)
          observer.disconnect()
        }
      },
      { threshold: 0.35 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <span
      ref={ref}
      aria-hidden
      data-play={play ? '' : undefined}
      className={cn('who-art block', className)}
      // Our own build-time markup (who-art-svgs.ts), never user content.
      dangerouslySetInnerHTML={{ __html: WHO_ART[name] }}
    />
  )
}
