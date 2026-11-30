/**
 * `window.localStorage`, or null where the browser gives none.
 *
 * Two browser behaviours make a bare `window.localStorage.x()` throw:
 * - Blocked site data (some private modes and WebViews) throws on access.
 * - WebKit answers null once `window.close()` has been called on the page,
 *   even when the tab then stays open (https://bugs.webkit.org/show_bug.cgi?id=135330).
 *   iOS Safari keeps a tab another app opened, so the consent page's Not now
 *   leaves exactly that page behind (#3625).
 */
export function localStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage ?? null
  } catch {
    // error-reporting: log-only — storage denied by the browser's settings;
    // callers treat it as "nothing stored", and no line of ours would change.
    return null
  }
}

/**
 * True when `window.localStorage` reads null: WebKit's answer after
 * `window.close()`. Read it only after a close the browser refused. Storage
 * that throws on access was blocked from the start, so Firebase's availability
 * probe at init never chose it and the page still works: that is not "lost".
 */
export function localStorageLost(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage === null
  } catch {
    // error-reporting: log-only — a throwing getter is blocked storage, which
    // was blocked at init too, so Firebase never chose it.
    return false
  }
}
