/**
 * Connecting a DIFFERENT account than the one the browser is logged into.
 *
 * The Meta connects deliberately send no forced login: `auth_type=reauthenticate`
 * made every connect re-enter a password, which on mobile — where the password
 * lives in a manager the in-app browser cannot reach — stopped Instagram
 * connects partway (#1271). The price was that nobody could pick a
 * different account: Instagram silently hands back whichever one is logged in.
 * On 2026-09-25 a new user connected the same wrong Instagram account twice,
 * disconnected it twice, and then tried three more times without getting past
 * Instagram's screen.
 *
 * So the fast path stays the default, and a fresh login is asked for only when
 * the user says "not this one": the explicit "Use a different account" action,
 * or reconnecting a platform they disconnected minutes ago.
 */

/**
 * The query parameters that make each provider show its login screen even when
 * someone is already logged in.
 *
 *  - Instagram (Business Login): `force_reauth=true` — "forces an app user to
 *    use their Instagram professional account credentials to log into your app
 *    even if the user is logged into Instagram."
 *  - Facebook Login: `auth_type=reauthenticate`.
 *  - TikTok (Login Kit for Web): `disable_auto_auth=1` — "When set to 0, skips
 *    the authorization page for valid sessions. When set to 1, always displays
 *    the authorization page." It is the authorization page, not a login: the
 *    docs describe no account chooser, so TikTok also gets the hint below.
 *    On 2026-11-25 one person disconnected and reconnected TikTok four times
 *    in six minutes, each connect done in seconds with no screen shown (#3417).
 *
 * Threads is absent on purpose: its authorize endpoint documents no such
 * parameter, so the only way to switch is to change account on threads.net
 * first — which the UI says instead of pretending to do it.
 */
const FORCE_LOGIN_PARAMS: Record<string, Record<string, string>> = {
  instagram: { force_reauth: 'true' },
  facebook: { auth_type: 'reauthenticate' },
  tiktok: { disable_auto_auth: '1' },
}

/** Platforms where "log in as someone else" depends on the provider's session. */
const SESSION_BOUND_PLATFORMS = new Set(['instagram', 'facebook', 'threads', 'tiktok'])

/**
 * Where switching happens on the provider's side, the copy (in
 * `socials.switchAccount`) that says how. Threads has nothing else; TikTok
 * shows its authorization page again, but for whichever account is logged in.
 */
const SWITCH_HINTS = {
  threads: 'threadsHint',
  tiktok: 'tiktokHint',
} as const

export type SwitchHintKey = (typeof SWITCH_HINTS)[keyof typeof SWITCH_HINTS]

export function switchAccountHint(platform: string): SwitchHintKey | null {
  return SWITCH_HINTS[platform.toLowerCase() as keyof typeof SWITCH_HINTS] ?? null
}

export function canForceLogin(platform: string): boolean {
  return platform.toLowerCase() in FORCE_LOGIN_PARAMS
}

export function forceLoginParams(platform: string): Record<string, string> {
  return FORCE_LOGIN_PARAMS[platform.toLowerCase()] ?? {}
}

/** Whether "Use a different account" means anything for this platform. */
export function offersAccountSwitch(platform: string): boolean {
  return SESSION_BOUND_PLATFORMS.has(platform.toLowerCase())
}

/**
 * How long a disconnect counts as "that was the wrong account". Long enough to
 * cover reading the connections page and trying again, short enough that
 * reconnecting next week gets the passwordless path back.
 */
export const RECENT_DISCONNECT_WINDOW_MS = 15 * 60 * 1000

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>

const storageKey = (platform: string) => `antwork_disconnected_at:${platform.toLowerCase()}`

function defaultStore(): KeyValueStore | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    // error-reporting: log-only — storage blocked (private mode, WebView);
    // the automatic switch just does not happen, the explicit one still does.
    return null
  }
}

export function rememberDisconnect(
  platform: string,
  store: KeyValueStore | null = defaultStore(),
  now: number = Date.now()
): void {
  try {
    store?.setItem(storageKey(platform), String(now))
  } catch {
    // error-reporting: log-only — see defaultStore.
  }
}

export function recentlyDisconnected(
  platform: string,
  store: KeyValueStore | null = defaultStore(),
  now: number = Date.now()
): boolean {
  try {
    const raw = store?.getItem(storageKey(platform))
    const at = raw ? Number(raw) : NaN
    return Number.isFinite(at) && now - at >= 0 && now - at < RECENT_DISCONNECT_WINDOW_MS
  } catch {
    // error-reporting: log-only — see defaultStore.
    return false
  }
}
