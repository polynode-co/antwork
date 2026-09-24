/**
 * The account picker an OAuth callback asked for, held above React.
 *
 * LinkedIn, YouTube and Facebook land back on Connections with
 * `?select=<platform>&sessionId=<id>`. The page lifts that into state and strips
 * the params at once, so a reload or the back button cannot reopen a selection
 * session that has already been spent. Correct on its own — but the params
 * were then the ONLY record, and component state does not survive a remount.
 *
 * The page does get remounted, on nearly every OAuth return. An OAuth return is
 * a full page load, so `currentWorkspace` starts null; the page mounts, its
 * effect opens the picker and strips the URL, and only afterwards does the
 * workspace layout's effect set `currentWorkspace`. `(app)/layout.tsx` then
 * swaps `<>{children}</>` for the chrome wrapper, which React treats as a new
 * tree, and the page mounts again with no params and no picker. AuthGuard's
 * optimistic `authorized` → `loading` flip does the same thing on other timings,
 * which is why it failed some of the time rather than all of it.
 *
 * Measured on prd 2026-09-17: four YouTube callbacks in four minutes all
 * redirected to `?select=youtube&sessionId=…` with 200s, and not one of them was
 * followed by the `/api/socials/youtube/accounts` fetch the picker makes on
 * open. The user saw Connections flash and nothing else, gave up, and deleted
 * their account.
 *
 * A module-level variable is the right lifetime for this, not sessionStorage:
 * it survives a remount inside one page load, and does not survive a reload,
 * which is exactly the property the URL-stripping exists to protect.
 */

/**
 * `oauth_sessions` documents expire ten minutes after the callback writes them
 * (`expiresAtTimestamp` in each callback). A picker held longer than that would
 * open onto an accounts fetch that has nothing left to return.
 */
export const PICKER_SESSION_TTL_MS = 10 * 60 * 1000

type HeldPicker = { platform: string; sessionId: string; heldAt: number }

let held: HeldPicker | null = null

/** Record the picker the URL asked for, before the URL is stripped. */
export function holdPendingPicker(platform: string, sessionId: string, now = Date.now()): void {
  // Server renders share module state across requests. Nothing calls this
  // outside an effect, but a leak here would hand one user's picker to another.
  if (typeof window === 'undefined') return
  held = { platform, sessionId, heldAt: now }
}

/** The picker to restore on (re)mount, or null when there is none or it has expired. */
export function readPendingPicker(now = Date.now()): { platform: string; sessionId: string } | null {
  if (typeof window === 'undefined' || held === null) return null
  if (now - held.heldAt > PICKER_SESSION_TTL_MS) {
    held = null
    return null
  }
  return { platform: held.platform, sessionId: held.sessionId }
}

/** The picker closed or connected. Nothing to restore any more. */
export function releasePendingPicker(): void {
  held = null
}
