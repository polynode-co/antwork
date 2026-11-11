/**
 * Collapse a Firebase `providerId` onto one `method` vocabulary.
 *
 * This lives outside `analytics.ts` for the same reason `internal-accounts.ts`
 * does: that module is `'use client'`, and the welcome-email API route needs
 * this mapping too.
 *
 * Firebase hands back `google.com` / `password` / `github.com`, but the
 * sign-in funnel (`authAnalytics`) fires `google` or `email`. Until 2026-08-19
 * `sign_up` passed the raw providerId straight through, so the one funnel worth
 * having — attempted -> completed -> signed up, broken down by method — could
 * not be broken down at all: the last step's labels never matched the first two.
 *
 * `password` maps to `email` because that is the provider Firebase attaches to
 * an email-link (magic link) sign-in. Email/password itself was removed in the
 * passwordless pivot, so a `password` provider now means magic link and nothing
 * else.
 */
export function normalizeAuthMethod(providerId: string | null | undefined): string {
  switch (providerId) {
    case 'google.com':
      return 'google'
    case 'password':
    case 'emailLink':
      return 'email'
    case 'github.com':
      return 'github'
    default:
      return providerId || 'unknown'
  }
}

/**
 * Decide which surface a signup came FROM, given the URL it happened on.
 *
 * `/oauth/consent` is only ever reached from the agent service's `/authorize`
 * redirect, so signing up there means an AI client sent them. Every other page
 * means they found the site.
 *
 * The whole URL is tested, decoded, rather than just the path. The magic-link
 * flow completes on `/auth/finish?returnUrl=<the consent URL, encoded>` and
 * only *then* returns to consent, so at the moment the profile is created the
 * path is `/auth/finish` and the only trace of where they came from is inside
 * that parameter. Magic link is also the slowest way in, which is exactly the
 * population most worth labelling correctly.
 *
 * Deliberately not reading `signup_surface` off anything server-side: an
 * MCP-first user still signs in on our own consent page, so the web path claims
 * the signup latch for them too, and the surface has to be decided from the
 * browser or not at all.
 */
export function signupSurfaceFromUrl(href: string | null | undefined): 'web' | 'mcp' {
  if (!href) return 'web'
  let decoded = href
  try {
    decoded = decodeURIComponent(href)
  } catch {
    // error-reporting: log-only — a lone '%' in the URL the browser is already
    // sitting on is not a defect of ours, and `decoded` keeps the raw string,
    // which still matches the direct /oauth/consent case. Worst outcome is one
    // signup labelled 'web'.
  }
  return decoded.includes('/oauth/consent') ? 'mcp' : 'web'
}

/**
 * The AI client a consent-screen signup is for: the `client_name` on the
 * `/oauth/consent` URL the agent service's /authorize redirect builds
 * ("Claude", "ChatGPT", "Cursor"). The browser can be on the consent page
 * itself, or on our sign-in email's link (`/verify-email` → `/auth/finish`),
 * which carries the consent URL one or two hops deep (`continueUrl`,
 * `returnUrl`). Null anywhere else. Client-supplied: the server clamps it.
 *
 * Without it an MCP-first signup said only "inside an AI", and the AI was
 * known only from a later tool call, which a signup may never make (#2728).
 */
export function signupAiClientFromUrl(href: string | null | undefined): string | null {
  if (!href) return null
  let current: URL
  try {
    current = new URL(href)
  } catch {
    // error-reporting: log-only — an unreadable URL just means no client name.
    return null
  }
  for (let depth = 0; depth < 4; depth++) {
    if (/\/oauth\/consent\/?$/.test(current.pathname)) {
      const name = (current.searchParams.get('client_name') ?? '').trim().slice(0, 60)
      return name || null
    }
    const next = current.searchParams.get('continueUrl') ?? current.searchParams.get('returnUrl')
    if (!next) return null
    try {
      current = new URL(next, current.origin)
    } catch {
      // error-reporting: log-only — an unreadable hop just means no client name.
      return null
    }
  }
  return null
}
