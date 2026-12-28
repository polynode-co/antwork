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

/** How long a new try waits for the helper iframe to load again before it opens the popup anyway. */
const IFRAME_RELOAD_MS = 3000;

/** Our own origin's helper iframe holding an error page instead of Firebase's helper, if there is one. */
function failedAuthIframe(): HTMLIFrameElement | null {
  const iframe = document.querySelector<HTMLIFrameElement>(`iframe[src^="${window.location.origin}/__/auth/iframe"]`);
  if (!iframe) return null;
  try {
    const helper = iframe.contentWindow as (Window & { fireauth?: unknown }) | null;
    // `about:blank` until the first answer arrives: still loading.
    if (!helper || helper.location.href === 'about:blank' || helper.document.readyState !== 'complete') return null;
    return helper.fireauth ? null : iframe;
  } catch {
    // error-reporting: log-only — our own origin, yet closed to us: the
    // browser's error page for a request that got no answer.
    return iframe;
  }
}

/**
 * Loads Firebase's hidden helper iframe again, in place.
 *
 * The popup's answer arrives through that iframe, and Firebase makes it once
 * per page load: it opens the popup without noticing that the iframe got an
 * error page, and never asks for it again. Every later try then ended with
 * the popup back from Google and nobody listening, until the page itself was
 * reloaded (#437). Its address, `#` part included, holds its link to this
 * page, so the same address picks up from there. By way of a blank page:
 * setting the address it already has would only move to its `#` part.
 *
 * Resolves once it has loaded. Chrome holds a load in this iframe back while a
 * popup opens from the same tap, so the popup has to come after it.
 */
function reloadAuthIframe(iframe: HTMLIFrameElement): Promise<void> {
  const { src } = iframe;
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, IFRAME_RELOAD_MS);
    iframe.addEventListener('load', () => {
      iframe.addEventListener('load', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      iframe.src = src;
    }, { once: true });
    iframe.src = 'about:blank';
  });
}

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
  // Nothing is awaited unless it failed, so a normal tap opens the popup as before.
  // An iframe on firebaseapp.com cannot be looked into, and is left alone.
  const failed = failedAuthIframe();
  if (failed) await reloadAuthIframe(failed);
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
