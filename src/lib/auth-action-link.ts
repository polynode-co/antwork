/**
 * Routing for Firebase Auth email action links.
 *
 * The Firebase project's custom action URL is `/verify-email`, and Firebase
 * sends EVERY email action there — not just verification. A magic sign-in link
 * arrives as `/verify-email?mode=signIn&oobCode=…&continueUrl=…/auth/finish`,
 * and that page only understood `mode=verifyEmail`, so a magic link showed
 * "Something went wrong verifying your email" instead of signing the user in.
 *
 * With a custom action URL, forwarding to `continueUrl` is our job: Firebase's
 * hosted handler would have done it, ours has to do it here.
 */

/** Action params `isSignInWithEmailLink` needs to see on the finish page. */
const FORWARDED_PARAMS = ['apiKey', 'oobCode', 'mode', 'lang', 'tenantId'] as const

const DEFAULT_SIGN_IN_FINISH = '/auth/finish'

/**
 * Where to send a non-verification action link, or `null` when the current
 * page should handle it itself.
 *
 * Returns a same-origin path with query. `continueUrl` is honoured only when it
 * is on `origin`, so the link can't be turned into an open redirect.
 */
export function resolveAuthActionForward(search: string, origin: string): string | null {
  const params = new URLSearchParams(search)
  if (params.get('mode') !== 'signIn' || !params.get('oobCode')) {
    return null
  }

  let target = new URL(DEFAULT_SIGN_IN_FINISH, origin)
  const continueUrl = params.get('continueUrl')
  if (continueUrl) {
    try {
      const candidate = new URL(continueUrl, origin)
      if (candidate.origin === origin) target = candidate
    } catch { // error-reporting: log-only — a malformed continueUrl falls back to the default finish page
    }
  }

  for (const key of FORWARDED_PARAMS) {
    const value = params.get(key)
    if (value) target.searchParams.set(key, value)
  }

  return `${target.pathname}${target.search}`
}
