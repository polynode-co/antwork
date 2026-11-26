import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * A logged-out visitor must keep one PostHog identity across page loads.
 *
 * `AuthProvider` is mounted in the root locale layout, so it wraps the
 * marketing site as well as the app, and `onAuthStateChanged` resolves to
 * "no user" on every page load by every logged-out visitor. It used to call
 * `posthogAnalytics.reset()` there unconditionally, and `reset()` regenerates
 * the anonymous distinct_id — so every marketing page view became a new person.
 *
 * What that did:
 *
 *  - Each logged-out page load could become a new anonymous person, while a
 *    signed-in user consolidated every event into one person.
 *  - Person records became anonymous fragments.
 *  - It silently defeated `person_profiles: 'always'`, whose whole purpose is
 *    to stamp `$initial_referring_domain` / `$initial_utm_*` on the anonymous
 *    person and carry them onto the identified one at signup. With the id dying
 *    each page view, "initial" degraded to "this page view": identified
 *    users carried a first touch that cannot happen, such as `antwork.io` or
 *    `checkout.stripe.com`.
 *
 * The reset itself has to stay: sign-outs that never call `logout()` (token
 * expiry, a revoked session, the allowlist `signOut`) still need it. What must
 * hold is that it fires only on a real signed-in -> signed-out transition.
 */

const AUTH_CONTEXT = readFileSync(
  join(process.cwd(), 'src/components/auth/auth-context.tsx'),
  'utf8'
)

/** The `onAuthStateChanged` callback, where the regression lived. */
function authStateHandler(): string {
  const start = AUTH_CONTEXT.indexOf('onAuthStateChanged(instance, async (firebaseUser)')
  expect(start).toBeGreaterThan(-1)
  const end = AUTH_CONTEXT.indexOf('return unsubscribe;', start)
  expect(end).toBeGreaterThan(start)
  return AUTH_CONTEXT.slice(start, end)
}

describe('anonymous identity stability', () => {
  it('guards every reset in the auth-state handler behind the latch', () => {
    const handler = authStateHandler()
    const resets = handler.match(/posthogAnalytics\.reset\(\)/g) ?? []

    // If this fires, an unguarded reset was added back to the handler.
    expect(resets.length).toBeGreaterThan(0)

    for (const match of handler.matchAll(/posthogAnalytics\.reset\(\)/g)) {
      const preceding = handler.slice(0, match.index)
      const guard = preceding.lastIndexOf('hasIdentifiedUser.current')
      const branch = preceding.lastIndexOf('} else {')
      expect(guard).toBeGreaterThan(-1)
      // The latch check must be the nearest thing above the reset, not some
      // earlier unrelated mention of it.
      expect(guard).toBeGreaterThan(branch)
    }
  })

  it('sets the latch when a user is identified', () => {
    const handler = authStateHandler()
    const latch = handler.indexOf('hasIdentifiedUser.current = true')
    const identify = handler.indexOf('posthogAnalytics.identify(')
    expect(latch).toBeGreaterThan(-1)
    expect(identify).toBeGreaterThan(-1)
    // Set it before identifying, so an identify that throws still counts as a
    // session that must be reset on the way out.
    expect(latch).toBeLessThan(identify)
  })

  it('clears the latch on an explicit logout', () => {
    // `logout()` resets on its own, before signOut cuts the identity link. The
    // `onAuthStateChanged` null that follows must not reset a second time —
    // reset() also drops the `app_env` super property from later events.
    expect(AUTH_CONTEXT).toMatch(/hasIdentifiedUser\.current = false;\s*\n\s*posthogAnalytics\.reset\(\)/)
  })

  it('keeps the latch a ref, so it survives re-render without re-running the effect', () => {
    expect(AUTH_CONTEXT).toMatch(/const hasIdentifiedUser = useRef\(false\)/)
    expect(AUTH_CONTEXT).toMatch(/import React, \{[^}]*useRef[^}]*\} from 'react'/)
  })
})
