/**
 * A connect that hands off to the network's own app and comes back to a page
 * that never unloaded (#3336).
 *
 * The unfinished-connect check (`takeAbandonedConnect`) used to run only when
 * the Connections page mounted. On a phone, "Connect Instagram" can open
 * Instagram's app instead of a page in this tab, so this page stays loaded:
 * back from the app it is only visible again, no mount, no check. On
 * 2026-11-25 one iPhone Safari user pressed "Connect Instagram" five times in
 * seven minutes that way, with no reload between the presses: none connected,
 * and none got the "you came back without an account" help or sent
 * `social_connect_abandoned`.
 *
 * So the page also asks when it is visible again after having been hidden
 * during a pending connect. It waits `RETURN_SETTLE_MS` first: an app that
 * hands the sign-in back through our callback brings this tab to the front a
 * moment before navigating it, and that navigation (`pagehide`) is an outcome
 * on its way, not an abandoned connect.
 *
 * DOM-free apart from the targets passed in, so it is tested without a browser
 * (the same shape as `src/lib/handoff.ts`).
 */
import { clearPendingConnect, hasPendingConnect, takeAbandonedConnect } from './pending-connect'

/** The query parameters a connect's outcome comes back with on Connections. */
export const CONNECT_OUTCOME_PARAMS = ['success', 'error', 'notice', 'select', 'paywall'] as const

export function hasConnectOutcome(params: { get(name: string): string | null }): boolean {
  return CONNECT_OUTCOME_PARAMS.some((name) => Boolean(params.get(name)))
}

/** How long the page must stay in front after coming back before the connect counts as abandoned. */
export const RETURN_SETTLE_MS = 1500

interface Listenable {
  addEventListener(type: string, listener: (event?: unknown) => void): void
  removeEventListener(type: string, listener: (event?: unknown) => void): void
}

export type AbandonedConnect = { platform: string; secondsAway: number; startedAt: number }

/**
 * How far before the press a server-side `connectedAt` still counts as that
 * press's account: the browser's clock and ours disagree by a little.
 */
export const CONNECT_CLOCK_SKEW_MS = 2 * 60 * 1000

/**
 * Whether an account on the abandoned connect's platform was connected after
 * it started (#3474). The pending record lives in this tab's sessionStorage,
 * and a connect can finish in another tab: on 2026-11-26 an Android Chrome
 * user's Instagram callback opened a new tab, the account connected, and the
 * first tab, visible again, reported `social_connect_abandoned` and reopened
 * the Instagram check. `connectedAt` is rewritten on every connect, so a
 * reconnect of an account already in the list counts too. Pending accounts
 * (waiting on a checkout) count: the connect itself finished.
 */
export function arrivedSince(
  accounts: ReadonlyArray<{ platform?: string; connectedAt?: Date | string | null }>,
  abandoned: Pick<AbandonedConnect, 'platform' | 'startedAt'>,
): boolean {
  const since = abandoned.startedAt - CONNECT_CLOCK_SKEW_MS
  return accounts.some((account) => {
    if (account.platform !== abandoned.platform || !account.connectedAt) return false
    const at = new Date(account.connectedAt).getTime()
    return Number.isFinite(at) && at >= since
  })
}

/**
 * Watch for the page coming back while a connect started here is pending.
 * `onAbandoned` runs once per abandoned connect (the record is consumed).
 * Returns the unsubscribe for an unmount.
 */
export function watchConnectReturn(
  env: {
    doc: Listenable & { visibilityState?: string }
    win: Listenable
    /** The current query string, read when the check runs. */
    search: () => string
    setTimer?: (fn: () => void, ms: number) => unknown
    clearTimer?: (id: unknown) => void
  },
  onAbandoned: (abandoned: AbandonedConnect) => void,
): () => void {
  const setTimer = env.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = env.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>))
  // Hidden while a connect was pending: the next time in front is a return.
  let awayDuringConnect = false
  let timer: unknown = null

  const cancel = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  const check = () => {
    timer = null
    awayDuringConnect = false
    if (hasConnectOutcome(new URLSearchParams(env.search()))) {
      // The outcome is in the URL; the mount effect owns it.
      clearPendingConnect()
      return
    }
    const abandoned = takeAbandonedConnect()
    if (abandoned) onAbandoned(abandoned)
  }

  const back = () => {
    if (!awayDuringConnect) return
    cancel()
    timer = setTimer(check, RETURN_SETTLE_MS)
  }

  const visibility = () => {
    if (env.doc.visibilityState === 'hidden') {
      cancel()
      if (hasPendingConnect()) awayDuringConnect = true
    } else if (env.doc.visibilityState === 'visible') {
      back()
    }
  }
  // The tab is navigating away: whatever comes next is a new page.
  const leaving = () => cancel()
  // Restored from the bfcache (the back button from the provider's page): a
  // return like any other, which no mount sees either.
  const shown = (event?: unknown) => {
    if ((event as { persisted?: boolean } | undefined)?.persisted) back()
  }

  env.doc.addEventListener('visibilitychange', visibility)
  env.win.addEventListener('pagehide', leaving)
  env.win.addEventListener('pageshow', shown)
  return () => {
    cancel()
    env.doc.removeEventListener('visibilitychange', visibility)
    env.win.removeEventListener('pagehide', leaving)
    env.win.removeEventListener('pageshow', shown)
  }
}
