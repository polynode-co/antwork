/**
 * `?connect=<platform>`: a link from outside the app (the welcome email) that
 * lands on Connections and goes straight into that platform's OAuth screen.
 *
 * The OAuth start itself cannot be linked to. Every `/api/socials/<p>/connect`
 * needs a Firebase ID token or a signed MCP connect token (see
 * `socials/connect-auth.ts`), and an email has neither. So the link carries
 * only the intent; `/home` forwards it, and the socials tab starts the same
 * connect a click would, with the signed-in user's token.
 */
export const CONNECT_PLATFORMS = [
  'linkedin',
  'x',
  'instagram',
  'facebook',
  'threads',
  'tiktok',
  'youtube',
  'pinterest',
  'bluesky',
  'discord',
  'mastodon',
  'telegram',
  'google_business',
  'slack',
] as const

export type ConnectPlatform = (typeof CONNECT_PLATFORMS)[number]

export const CONNECT_PARAM = 'connect'

/**
 * Platforms shown as "Coming soon" instead of a connect button, for a platform
 * whose API access is not open to every account yet: such a client only fails
 * at the first publish, after the user has written a post. Accounts already connected
 * keep working (and can reconnect); only new connects are held.
 * `buildConnectLinks` (`connect-links.ts`) holds these out of the links MCP
 * `get_connection_urls` and the REST API hand out.
 *
 * Empty: no platform is held.
 */
export const COMING_SOON_PLATFORMS: readonly ConnectPlatform[] = []

/**
 * Whether a new connect to this platform is held for this user. `exempt` is
 * the user's `AccessFlags.comingSoonExempt` in the browser, or
 * `isComingSoonExempt(uid)` (`connect-intent-server.ts`) on the server: who is
 * exempt is server only (#2891).
 */
export function isConnectComingSoon(platform: string, exempt: boolean = false): boolean {
  if (exempt) return false
  return (COMING_SOON_PLATFORMS as readonly string[]).includes(platform)
}

/**
 * `?reconnect=<accountId>`, next to `?connect=<platform>`: the connect to
 * restart is a reconnect of that account, not a new one.
 *
 * Set only by `connectAuthFailureResponse` (`socials/connect-auth.ts`), when a
 * reconnect link (`reauthenticate=true&accountId=…`) from an AI's chat is
 * opened after its token expired. Without it the restart after sign-in was a
 * new connect: Instagram's Professional-account question, the account-limit
 * check, and a fresh account instead of the expired one's token renewed.
 *
 * It grants nothing. Connections uses it only when it names an account of the
 * open workspace on that same platform, and the reconnect then goes through
 * `/api/socials/<accountId>/reauthenticate`, which checks the account's
 * workspace and the user's membership again.
 */
export const RECONNECT_PARAM = 'reconnect'

/** Firestore document ids: nothing that could carry a path, a query or a host. */
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,128}$/

export function parseReconnectTarget(value: string | null | undefined): string | null {
  return value && ACCOUNT_ID.test(value) ? value : null
}

/** An allowlist, so the param can only ever name a connect route that exists. */
export function parseConnectIntent(value: string | null | undefined): ConnectPlatform | null {
  return value && (CONNECT_PLATFORMS as readonly string[]).includes(value)
    ? (value as ConnectPlatform)
    : null
}
