/**
 * A phone or tablet, as far as a page can tell.
 *
 * Two places need it, both on the OAuth consent page, and both learned on dev
 * on 2026-10-10 from an iPhone running the Claude app:
 *
 * - The first-account step opens in a second tab. On a phone the connector's
 *   sign-in runs in an in-app browser with one view, and the new "tab" took
 *   that view over: the hand-back to Claude never ran, no token was exchanged,
 *   and the connector stayed disconnected until it was added again.
 * - Google One Tap is a corner prompt on a desktop, but a full sheet on a
 *   phone, so it covered the consent page before it had been read.
 *
 * Coarse pointer OR a mobile user agent: either alone misses something (an
 * iPad reports a desktop UA; a laptop with a touchscreen has a fine pointer).
 */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
  return coarse || /iPhone|iPad|iPod|Android|Mobile/i.test(window.navigator.userAgent)
}
