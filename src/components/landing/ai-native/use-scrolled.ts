'use client'

import { useSyncExternalStore } from 'react'

/**
 * Two thresholds, not one, and the gap between them is load-bearing.
 *
 * The compact header is ~21px shorter than the full one: less vertical
 * padding, a smaller mark, no language switcher. It is `sticky`, so it sits in
 * normal flow and that height comes off the document — and Chrome's scroll
 * anchoring answers a document that got shorter above the viewport by taking
 * the same distance off `window.scrollY`, to keep what you are looking at
 * still. Measured on dev: growing the header by 16px moved scrollY 79 -> 95,
 * and shrinking it moved it straight back.
 *
 * With one threshold that is a loop with no exit. Stop anywhere in the band
 * just past it — scrollY 12, say, which is where you land nudging down
 * from the top or easing back up to it — and: compact, so anchoring drops
 * scrollY below the threshold, so full, so anchoring puts it back above, so
 * compact. Every flip is a store change and a forced re-render, so React
 * counts a hundred nested updates and throws "Maximum update depth exceeded";
 * the public route's error boundary catches it and the visitor gets "Something
 * went wrong" for doing nothing but scrolling. It reads as a page that breaks
 * at random, because the band is narrow and only stopping inside it bites.
 *
 * So the state that shortens the page must not be reachable from the state
 * that lengthens it by a single anchoring correction. COMPRESS_AT - EXPAND_AT
 * has to stay comfortably wider than the height the header gives up: 40
 * against 24 leaves the design room to move without anyone re-deriving this.
 * `test/unit/header-scroll-hysteresis.test.ts` replays the feedback loop and
 * fails if that margin is ever spent.
 */
export const COMPRESS_AT = 48
export const EXPAND_AT = 8

/**
 * How much shorter the page gets when the header compresses, rounded up.
 * Measured 85 -> 64 at 1512px and 83 -> 65 at 1710px; 24 is the ceiling the
 * thresholds have to clear, with room for a font that loads late.
 *
 * Not used to lay anything out. It exists so the guard test replays the real
 * feedback distance instead of a guess.
 */
export const HEADER_COLLAPSE_PX = 24

/**
 * The transition, with no window and no React in it.
 *
 * Hysteresis means the next state depends on the current one, and a
 * `getSnapshot` called during render is the wrong place to decide anything.
 * The scroll listener owns the transition; `getSnapshot` only reports it.
 */
export function nextScrolledState(previous: boolean, scrollY: number): boolean {
  return previous ? scrollY > EXPAND_AT : scrollY >= COMPRESS_AT
}

/**
 * The three store functions are module constants, and have to stay that way.
 *
 * #928 fixed a different cause of the same "Maximum update depth" error: they
 * were inline arrows inside the hook, so every render handed React fresh
 * identities, it re-ran the subscription effect, re-read a `window.scrollY`
 * that had moved, and re-rendered. `install-panel.tsx` keeps its own store
 * functions hoisted for the same reason.
 */
let scrolled = false
const listeners = new Set<() => void>()

function readScroll(): void {
  const next = nextScrolledState(scrolled, window.scrollY)
  if (next === scrolled) return
  scrolled = next
  for (const listener of listeners) listener()
}

function subscribeToScroll(onChange: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('scroll', readScroll, { passive: true })
  }
  listeners.add(onChange)
  // A browser restoring scroll position lands mid-page and fires no scroll
  // event, so seed from where we actually are rather than wait for a wheel.
  readScroll()
  return () => {
    listeners.delete(onChange)
    if (listeners.size === 0) {
      window.removeEventListener('scroll', readScroll)
    }
  }
}

const getScrolledSnapshot = (): boolean => scrolled

/** A fresh load is at the top, which is what the server can safely assume. */
const getScrolledServerSnapshot = (): boolean => false

/**
 * True once the page has moved far enough off the top to compress the header.
 *
 * `useSyncExternalStore` rather than an effect that seeds state: a browser that
 * restores scroll position lands mid-page, and a header that only learns it is
 * scrolled on the next wheel event spends that whole time in the wrong shape.
 */
export function useScrolled(): boolean {
  return useSyncExternalStore(
    subscribeToScroll,
    getScrolledSnapshot,
    getScrolledServerSnapshot
  )
}
