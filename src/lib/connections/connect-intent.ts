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
 * Who may still connect a held platform: the founder, to test the flow, and
 * review-account@example.test, a test account to sign in
 * with.
 */
const COMING_SOON_EXEMPT_USER_IDS: ReadonlySet<string> = new Set([
  'RedactedUid03000000000000000', // review-account@example.test (prd)
  'RedactedUid05000000000000000', // tester-1@example.com (prd)
  'RedactedUid02000000000000000', // the founder's dev account
])

export function isConnectComingSoon(platform: string, userId?: string | null): boolean {
  if (userId && COMING_SOON_EXEMPT_USER_IDS.has(userId)) return false
  return (COMING_SOON_PLATFORMS as readonly string[]).includes(platform)
}

/** An allowlist, so the param can only ever name a connect route that exists. */
export function parseConnectIntent(value: string | null | undefined): ConnectPlatform | null {
  return value && (CONNECT_PLATFORMS as readonly string[]).includes(value)
    ? (value as ConnectPlatform)
    : null
}
