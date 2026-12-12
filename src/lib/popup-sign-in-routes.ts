import { locales } from '@/i18n/config'

/**
 * The pages with a "Continue with Google" button, which signs in through a
 * popup (`signInWithGoogle` in `auth-context.tsx`): the login page and the
 * MCP consent page, in either locale.
 *
 * On these, Firebase Auth starts its popup helper as the page loads, so on a
 * phone or in Safari the popup opens at once from the tap, inside the browser's
 * user-gesture window. Every other page leaves it out (`firebase-auth.ts`): a
 * marketing page has no such button, and the helper is ~130 KB of Google
 * script and an iframe (#3746). Reached by a client-side navigation instead of
 * a page load, the helper loads at the tap and the popup opens only after it,
 * too late for iPhone Safari, which blocks it; `signInWithGoogle` then signs
 * in by redirect, which comes back to the page as a full load, helper and all.
 */
const POPUP_SIGN_IN_PATHS = ['/login', '/oauth/consent']

export function startsPopupHelper(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length > 0 && (locales as readonly string[]).includes(segments[0])) segments.shift()
  const path = `/${segments.join('/')}`
  return POPUP_SIGN_IN_PATHS.some((route) => path === route || path.startsWith(`${route}/`))
}
