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
