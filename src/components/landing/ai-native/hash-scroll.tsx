'use client'

// Makes the landing page's #anchors actually land.
//
// Every anchor here was broken, not just the new one: /#features,
// /#how-it-works, /#pricing and /#faq all set the hash and left the reader at
// the top of the page, in dev and in a production build alike.
//
// Two things combine to cause it. The browser runs its fragment scroll during
// initial parse, before the hero media and the sections below have taken their
// final height, so the target has moved by the time layout settles. And
// `html { scroll-behavior: smooth }` in globals.css turns that scroll into an
// animation, which a subsequent layout shift interrupts and never resumes.
//
// So the scroll is redone here once the page has settled, with an explicit
// `instant` behavior: relying on the CSS default means inheriting the same
// smooth animation that is failing in the first place. The offset matches the
// `scroll-mt-24` the sections carry, measured off the sticky header so the
// heading does not end up underneath it.

import { useEffect } from 'react'

function scrollToHash() {
  const id = decodeURIComponent(window.location.hash.slice(1))
  if (!id) return
  const el = document.getElementById(id)
  if (!el) return

  const header = document.querySelector('header')
  const offset = (header?.getBoundingClientRect().height ?? 64) + 24

  window.scrollTo({
    top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset),
    behavior: 'instant' as ScrollBehavior,
  })
}

export function HashScroll() {
  useEffect(() => {
    // Two passes: one after first paint, one after late media has had a chance
    // to reflow. The second is a no-op when nothing moved.
    const first = window.setTimeout(scrollToHash, 120)
    const second = window.setTimeout(scrollToHash, 600)

    // Clicking a nav anchor while already on the landing changes the hash
    // without remounting, so the effect above never re-runs.
    window.addEventListener('hashchange', scrollToHash)

    return () => {
      window.clearTimeout(first)
      window.clearTimeout(second)
      window.removeEventListener('hashchange', scrollToHash)
    }
  }, [])

  return null
}
