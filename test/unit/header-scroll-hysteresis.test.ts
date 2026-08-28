import {
  COMPRESS_AT,
  EXPAND_AT,
  HEADER_COLLAPSE_PX,
  nextScrolledState,
} from '@/components/landing/ai-native/use-scrolled'

/**
 * The sticky header compresses on scroll, which shortens the document, which
 * makes Chrome's scroll anchoring subtract the same distance from
 * `window.scrollY`. That is a closed loop: the header's own state changes the
 * input it reads.
 *
 * With a single threshold it never settles. Landing anywhere in the band just
 * past it — 12px down, say — gave compact -> anchoring pushes below the
 * threshold -> full -> anchoring pushes back above -> compact, forever, until
 * React gave up at a hundred nested updates with "Maximum update depth
 * exceeded" and the public error boundary replaced the page with "Something
 * went wrong". Reported from dev on /solutions/businesses; reproduced by
 * scrolling back up to just short of the top.
 *
 * These tests are the loop, not the thresholds: `settle` runs the real
 * feedback until it either stops moving or is declared divergent. Change
 * COMPRESS_AT, EXPAND_AT or the header's collapsed height and this fails
 * before a visitor finds it.
 */

/** One turn of the loop: decide, then let anchoring answer the height change. */
function step(state: boolean, scrollY: number): { state: boolean; scrollY: number } {
  const next = nextScrolledState(state, scrollY)
  if (next === state) return { state, scrollY }
  // Compressing shortens the page above the viewport, so the browser pulls the
  // offset down by the same amount; expanding pushes it back up.
  return { state: next, scrollY: scrollY + (next ? -HEADER_COLLAPSE_PX : HEADER_COLLAPSE_PX) }
}

/** Run the loop from one starting offset. Returns the number of flips. */
function settle(scrollY: number, startState = false): number {
  let state = startState
  let y = scrollY
  for (let flips = 0; flips <= 20; flips += 1) {
    const after = step(state, y)
    if (after.state === state) return flips
    state = after.state
    y = after.scrollY
  }
  return Number.POSITIVE_INFINITY
}

describe('landing header scroll state', () => {
  it('settles from every scroll offset near the top, in both directions', () => {
    // A tenth of a pixel, because subpixel offsets are what a trackpad
    // actually produces and `window.scrollY` is fractional.
    const unsettled: Array<{ y: number; from: boolean }> = []
    for (let tenths = 0; tenths <= 2000; tenths += 1) {
      const y = tenths / 10
      if (settle(y, false) > 1) unsettled.push({ y, from: false })
      if (settle(y, true) > 1) unsettled.push({ y, from: true })
    }
    expect(unsettled).toEqual([])
  })

  it('leaves more room between the thresholds than the header can collapse', () => {
    // The whole defence. An anchoring correction moves scrollY by at most
    // HEADER_COLLAPSE_PX, so it cannot carry the offset across the other
    // threshold while this holds.
    expect(COMPRESS_AT - EXPAND_AT).toBeGreaterThan(HEADER_COLLAPSE_PX)
  })

  it('would loop forever on the single threshold this replaced', () => {
    // Guards the test itself: if `settle` cannot detect divergence, the pass
    // above means nothing. This is the old behaviour — one threshold at 8.
    const singleThreshold = (y: number) => y > 8
    let state = false
    let y = 12
    let flips = 0
    for (; flips <= 20; flips += 1) {
      const next = singleThreshold(y)
      if (next === state) break
      y += next ? -HEADER_COLLAPSE_PX : HEADER_COLLAPSE_PX
      state = next
    }
    expect(flips).toBeGreaterThan(20)
  })

  it('compresses only once properly scrolled, and expands only near the top', () => {
    expect(nextScrolledState(false, COMPRESS_AT - 1)).toBe(false)
    expect(nextScrolledState(false, COMPRESS_AT)).toBe(true)
    // Already compressed, it stays compressed well below the compress point —
    // that is the hysteresis, and it is what stops the flicker.
    expect(nextScrolledState(true, COMPRESS_AT - 1)).toBe(true)
    expect(nextScrolledState(true, EXPAND_AT + 1)).toBe(true)
    expect(nextScrolledState(true, EXPAND_AT)).toBe(false)
    expect(nextScrolledState(false, 0)).toBe(false)
  })
})
