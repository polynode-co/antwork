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
] as const

export type ConnectPlatform = (typeof CONNECT_PLATFORMS)[number]

export const CONNECT_PARAM = 'connect'

/** An allowlist, so the param can only ever name a connect route that exists. */
export function parseConnectIntent(value: string | null | undefined): ConnectPlatform | null {
  return value && (CONNECT_PLATFORMS as readonly string[]).includes(value)
    ? (value as ConnectPlatform)
    : null
}
