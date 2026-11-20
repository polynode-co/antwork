/**
 * One tap per window for a button whose action is a navigation that can take
 * seconds to show (#3134).
 *
 * The mobile connect page's "Continue to {platform}" calls
 * `location.assign` and, on Android, nothing on screen changes while the
 * platform's login (or a hand-off to its app) loads. People tapped again: one
 * tapped 9 times in 2 seconds, which started 5 connects, and the first ended
 * `state_expired` an hour later. Every tap after the first inside the window
 * is ignored; once it passes, a navigation the browser blocked can be retried.
 */
export const CONNECT_TAP_WINDOW_MS = 10_000

export interface TapGuard {
  /** True for the tap that may act; false for one inside the window. */
  take(now?: number): boolean
  /** Open the guard again (the page came back from the back/forward cache). */
  reset(): void
}

export function createTapGuard(windowMs: number = CONNECT_TAP_WINDOW_MS): TapGuard {
  let last: number | null = null
  return {
    take(now = Date.now()) {
      if (last !== null && now - last < windowMs) return false
      last = now
      return true
    },
    reset() {
      last = null
    },
  }
}
