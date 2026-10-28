import { parseConnectIntent, type ConnectPlatform } from './connect-intent'

/**
 * The first-account step: the tab the consent page opens when someone allows an
 * AI client but has no social account for it to post to.
 *
 * Why a tab at all. Someone who signs up through the Claude connector can approve it and
 * never make a single tool call, so nothing said inside Claude can reach them. The consent
 * page is the one Antwork
 * screen every AI signup sees, but it cannot hold them there: the authorization
 * code dies 10 minutes after `/authorize` and Claude's token exchange shares
 * that clock, so the page has to hand back the moment they click Allow. The
 * step therefore runs beside it, in a tab opened by that click.
 *
 * The tab opens `/home?setup=<client>`, never the step directly. `AuthGuard`
 * sends an account without an active subscription to `/home`, which is exactly
 * a signup seconds old, and `/home` would then forward to Connections and drop
 * the step. Letting `/home` (and `/workspace/new`) settle the account first and
 * forward `setup` is the same route `?connect=` takes.
 *
 * The OAuth callbacks are untouched: every platform still lands on
 * `/workspace/<id>/connections?success=<platform>_connected`. A sessionStorage
 * marker, written when the step loads, is how Connections knows to send that
 * success back here. sessionStorage because the round trip to the provider is a
 * full cross-origin navigation in the same tab, which it survives and a module
 * variable does not.
 */

export const SETUP_PARAM = 'setup'

/**
 * The networks they said they post on, from the consent page's questions, so
 * the step lists those first. Comma-separated platform ids.
 */
export const NETWORKS_PARAM = 'networks'

/** Only real connect platforms, in the order given, each once. */
export function parseNetworks(value: string | null | undefined): ConnectPlatform[] {
  const seen = new Set<ConnectPlatform>()
  for (const part of (value ?? '').split(',')) {
    const platform = parseConnectIntent(part)
    if (platform) seen.add(platform)
  }
  return [...seen]
}

export const FIRST_ACCOUNT_PATH = '/setup/first-account'

const STORAGE_KEY = 'antwork:first-account-setup'

/** Long enough for a slow OAuth plus a picker; short enough not to hijack a later visit. */
export const FIRST_ACCOUNT_SETUP_TTL_MS = 30 * 60 * 1000

/**
 * The client name as shown to the user ("Claude", "ChatGPT", "Cursor").
 *
 * It arrives in a URL, so it is constrained to what a client name looks like
 * rather than trusted. React escapes it either way; this keeps it short and
 * printable in a heading.
 */
export function parseSetupClient(value: string | null | undefined): string | null {
  const name = value?.trim()
  if (!name || name.length > 40) return null
  return /^[\p{L}\p{N} ._()'-]+$/u.test(name) ? name : null
}

/** What the step says on arrival; only a cancelled checkout so far. */
export type FirstAccountNotice = 'checkout_cancelled'

/**
 * Marks the step's arrival straight from the consent page's hand-off.
 *
 * The consent page decides "nothing to post to" when it loads, and the user
 * can connect an account in another tab before clicking Allow. On 2026-10-12 a
 * new user signed up on the consent page, connected Instagram in the tab the
 * signup opened, came back and approved Claude, and was shown "connect your
 * first account" with one already connected. Only this arrival skips ahead when
 * an account exists: "Add another account" uses the same page on purpose.
 */
export const FROM_CONSENT_PARAM = 'from'

export function firstAccountPath(
  client: string,
  connected?: string,
  notice?: FirstAccountNotice,
  /** An account picker to open on arrival (LinkedIn, Facebook, YouTube). */
  picker?: { select: string; sessionId: string },
  /** Set by the hand-off from the consent page; see `FROM_CONSENT_PARAM`. */
  fromConsent?: boolean,
  /** The networks they said they post on; see `NETWORKS_PARAM`. */
  networks?: readonly ConnectPlatform[]
): string {
  const params = new URLSearchParams({ client })
  if (fromConsent) params.set(FROM_CONSENT_PARAM, '1')
  if (networks?.length) params.set(NETWORKS_PARAM, networks.join(','))
  if (connected) params.set('connected', connected)
  if (notice) params.set('notice', notice)
  if (picker) {
    params.set('select', picker.select)
    params.set('sessionId', picker.sessionId)
  }
  return `${FIRST_ACCOUNT_PATH}?${params.toString()}`
}

type Marker = { client: string; startedAt: number }

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    // error-reporting: log-only — blocked storage (some private modes) throws on
    // access; the cost is landing on Connections instead of the step.
    return null
  }
}

export function markFirstAccountSetup(client: string, now = Date.now()): void {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify({ client, startedAt: now }))
  } catch {
    // error-reporting: log-only — quota or blocked storage; same cost as above.
  }
}

/** The client this tab is setting up for, while the marker is fresh. */
export function readFirstAccountSetup(now = Date.now()): string | null {
  let raw: string | null = null
  try {
    raw = storage()?.getItem(STORAGE_KEY) ?? null
  } catch {
    // error-reporting: log-only — blocked storage reads as "no step in progress".
    return null
  }
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Marker
    if (typeof parsed?.startedAt !== 'number') return null
    const age = now - parsed.startedAt
    if (age < 0 || age > FIRST_ACCOUNT_SETUP_TTL_MS) return null
    return parseSetupClient(parsed.client)
  } catch {
    // error-reporting: log-only — a corrupt record is treated as absent.
    return null
  }
}

export function clearFirstAccountSetup(): void {
  try {
    storage()?.removeItem(STORAGE_KEY)
  } catch {
    // error-reporting: log-only — nothing was stored, so nothing to clear.
  }
}

/** `success=instagram_connected` → `instagram`, for the platforms that exist. */
export function connectedPlatformFromSuccess(success: string | null): string | null {
  const match = success?.match(/^([a-z]+)_connected$/)
  return match ? match[1] : null
}
