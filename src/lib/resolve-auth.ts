import { getApps } from 'firebase/app'
import { type Auth, getAuth } from 'firebase/auth'

/**
 * The Auth instance an auth provider subscribes to, or null for "signed out".
 *
 * `imported` is the `auth` export of `@/lib/firebase-auth`. Since that module
 * was split out of `@/lib/firebase` (#3340), a client-side navigation from the
 * app to a public page can, now and then, run the provider's effect while that
 * binding still reads `undefined`, even though the module had already set Auth
 * up: Firebase threw `undefined is not an object (evaluating
 * 'W(e).onAuthStateChanged')` and the page's error boundary took over (#3426,
 * Connections -> /docs/limits, reproduced in Chrome).
 *
 * Firebase keeps the instance in its own registry, so `getAuth()` on the
 * default app returns the same object `initializeAuth` made. Only when no app
 * exists at all is there nothing to subscribe to; the caller then shows the
 * page signed out instead of throwing. `getAuth()` is never called without an
 * app: on one it would initialise Auth itself, with the IndexedDB persistence
 * `firebase-auth.ts` deliberately avoids.
 *
 * Error tier: log line. The instance is recovered, and nothing of the user's
 * is lost.
 */
export function resolveAuth(imported: Auth | undefined): Auth | null {
  if (imported) return imported
  if (getApps().length === 0) {
    console.warn('[auth] no Firebase app; showing the page signed out')
    return null
  }
  console.warn('[auth] auth binding read undefined; using the registered instance')
  return getAuth()
}
