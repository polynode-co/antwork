import { CONNECT_PARAM, parseConnectIntent, type ConnectPlatform } from './connect-intent'

/**
 * The platform an `/automate/<client>/<platform>` page is about, so a visitor
 * who signs up from one lands on that platform's connect instead of a generic
 * Connections page.
 *
 * Without it, a sign-up from an Instagram page landed in an app that did not
 * say "Instagram" anywhere.
 *
 * The platform goes through `parseConnectIntent`, the same allowlist the
 * welcome email's links use, so the segment can only ever name a connect route
 * that exists. Anything else, including the index and hub pages, gets the plain
 * `/login`.
 */
const AUTOMATE_LEAF = /^\/automate\/[a-z0-9-]+\/([a-z0-9-]+)\/?$/

export function automateConnectIntent(pathname: string | null | undefined): ConnectPlatform | null {
  const match = pathname ? AUTOMATE_LEAF.exec(pathname) : null
  return match ? parseConnectIntent(match[1]) : null
}

/**
 * Where a "Sign in" / "Start free" link on this page should point.
 *
 * Reuses the chain the welcome email already runs: `/login` forwards a
 * relative `returnUrl` once signed in (magic link and Google alike), `/home`
 * forwards `?connect=` to Connections, and the socials tab starts that
 * platform's connect with the user's own token.
 */
export function loginHrefFor(pathname: string | null | undefined): string {
  const platform = automateConnectIntent(pathname)
  if (!platform) return '/login'
  return `/login?returnUrl=${encodeURIComponent(`/home?${CONNECT_PARAM}=${platform}`)}`
}
