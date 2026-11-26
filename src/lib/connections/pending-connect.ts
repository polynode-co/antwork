/**
 * A social connect the browser started and never heard back about.
 *
 * Every other way a connect ends is observable server-side: the callback either
 * writes the account (`social_account_connected`) or redirects with a code
 * (`social_connect_failed`). This is the one that is not. The user leaves the
 * provider's screen some other way — back button, closing a login page, typing
 * our URL — so no callback ever reaches us and nothing on either side says so.
 *
 * Measured on prd: on 2026-09-16 a LinkedIn connect produced `/connect` → 307
 * and then, 19s later, a bare `/home` with no callback in between; on 2026-09-20
 * two Facebook connects did the same in 12s each. From the user's side that is
 * "I clicked LinkedIn, saw a spinner, and landed back where I started". From ours it was
 * nothing at all: a Facebook connect that neither connected nor failed.
 *
 * sessionStorage, not a module variable: the round trip is a full navigation
 * to another origin and back, which a module variable does not survive. Per
 * tab, which is also right — a connect started in one tab says nothing about
 * another. The flip side: a connect started here can finish in another tab
 * (a phone opening the callback in a new one), which cannot clear this
 * record, so the reporter asks the server first (`arrivedSince`, #3474).
 */

const STORAGE_KEY = 'antwork:pending-social-connect'

/**
 * How long a started connect stays "pending". Beyond this the user plainly
 * went and did something else; telling them about it on their next visit
 * would be noise.
 */
export const PENDING_CONNECT_TTL_MS = 10 * 60 * 1000

type PendingConnect = { platform: string; startedAt: number }

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    // error-reporting: log-only — blocked storage (some private modes) throws
    // on access; losing this only costs the abandon notice.
    return null
  }
}

/** Called immediately before the browser leaves for the provider. */
export function markConnectStarted(platform: string, now = Date.now()): void {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify({ platform, startedAt: now }))
  } catch {
    // error-reporting: log-only — quota or blocked storage; the only cost is
    // the abandon notice.
  }
}

/** An outcome arrived (success, error, or the account picker), so nothing was abandoned. */
export function clearPendingConnect(): void {
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    // error-reporting: log-only — blocked storage; nothing was recorded, so
    // there is nothing to clear.
  }
}

/**
 * Whether a connect started from this tab is still waiting for its outcome.
 * Reads without consuming: the page going into the background is not yet a
 * return, only the moment to remember that one may follow.
 */
export function hasPendingConnect(now = Date.now()): boolean {
  let raw: string | null = null
  try {
    raw = storage()?.getItem(STORAGE_KEY) ?? null
  } catch {
    // error-reporting: log-only — blocked storage; no record, so no return check.
    return false
  }
  if (!raw) return false
  try {
    const parsed = JSON.parse(raw) as PendingConnect
    const elapsed = now - parsed?.startedAt
    return typeof parsed?.platform === 'string' && elapsed >= 0 && elapsed <= PENDING_CONNECT_TTL_MS
  } catch {
    // error-reporting: log-only — a corrupt record; `takeAbandonedConnect` drops it.
    return false
  }
}

/**
 * The connect that was abandoned, if the page is loading with no outcome for it.
 *
 * Consumes the record either way, so each abandoned attempt is reported once.
 */
export function takeAbandonedConnect(
  now = Date.now()
): { platform: string; secondsAway: number; startedAt: number } | null {
  const store = storage()
  if (!store) return null
  let raw: string | null
  try {
    raw = store.getItem(STORAGE_KEY)
    store.removeItem(STORAGE_KEY)
  } catch {
    // error-reporting: log-only — blocked storage; no notice, nothing else lost.
    return null
  }
  if (!raw) return null
  let parsed: PendingConnect
  try {
    parsed = JSON.parse(raw) as PendingConnect
  } catch {
    // error-reporting: log-only — a corrupt record (another build, a manual
    // edit) is dropped above and simply not reported.
    return null
  }
  if (typeof parsed?.platform !== 'string' || typeof parsed?.startedAt !== 'number') return null
  const elapsed = now - parsed.startedAt
  if (elapsed < 0 || elapsed > PENDING_CONNECT_TTL_MS) return null
  return { platform: parsed.platform, secondsAway: Math.round(elapsed / 1000), startedAt: parsed.startedAt }
}
