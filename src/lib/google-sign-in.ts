import {
  type Auth,
  type AuthProvider,
  type UserCredential,
  browserPopupRedirectResolver,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { extractAuthErrorCode } from '@/lib/auth-error';
import { clearGoogleAttempt } from '@/lib/google-attempt';

/**
 * Google sign-in in a popup, or in this tab by redirect when the browser
 * blocks the popup. After a redirect starts, the promise never settles: the
 * page is leaving.
 *
 * Firebase opens the popup only once its helper iframe has loaded. Where that
 * did not start with the page (a sign-in page reached by a client-side
 * navigation, `popup-sign-in-routes.ts`), the popup opens after the tap's
 * user-gesture window, and iPhone Safari blocks it. The same sign-in then goes
 * on by redirect: Google, and back to this page, where
 * `completeGooglePopupRedirect` hands over the result. The auth handler is on
 * our own origin (#185), so the state it keeps survives the round trip in
 * browsers that partition storage.
 *
 * The resolver goes with each call: Auth is set up without one outside the
 * sign-in pages (`firebase-auth.ts`), and both ways need it.
 */
export async function signInWithGooglePopupOrRedirect(auth: Auth, provider: AuthProvider): Promise<UserCredential> {
  try {
    return await signInWithPopup(auth, provider, browserPopupRedirectResolver);
  } catch (error) {
    // error-reporting: log-only — rethrown; the sign-in pages classify and report it.
    if (extractAuthErrorCode(error) !== 'auth/popup-blocked') throw error;
    try {
      // Leaving by design, not an unfinished attempt (`google-attempt.ts`).
      clearGoogleAttempt();
      await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
    } catch {
      // error-reporting: log-only — the redirect could not start; the blocked
      // popup below is what the page reports and explains.
    }
    throw error;
  }
}

/**
 * The result of a sign-in that left by redirect and came back to this page
 * load, or null. On the sign-in pages Auth has the popup helper from the start
 * and has already signed the user in as the page loaded; this hands the same
 * result over once, for the page's checks and counting.
 */
export function completeGooglePopupRedirect(auth: Auth): Promise<UserCredential | null> {
  return getRedirectResult(auth, browserPopupRedirectResolver);
}
