'use client'

import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react'

/**
 * A `<video>` whose poster is fetched when the player is about to scroll into
 * view, for players that sit below the fold.
 *
 * `preload="none"` holds back the video, not the poster: the browser fetches a
 * poster with the page, wherever the player is, and nothing in HTML makes it
 * lazy. On the /automate pages that was a 43 KB image, several screens down,
 * downloading ahead of the stylesheet's last bytes and costing the first paint
 * about 0.3 s on slow 4G (#3332). Until the poster arrives the player shows
 * its own background, so give it one (`bg-ink`).
 */
export function LazyPosterVideo({ poster, children, ...props }: ComponentPropsWithoutRef<'video'>) {
  const ref = useRef<HTMLVideoElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    // A screen or so ahead, so the poster is there before the player is.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <video ref={ref} poster={near ? poster : undefined} {...props}>
      {children}
    </video>
  )
}
