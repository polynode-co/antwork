import { resolveRedirect, REDIRECT_MAP, type AuthStatus } from '@/lib/auth-redirect'

/**
 * AuthGuard must redirect once per decision, not once per render.
 *
 * Its effect depends on the router, and next-intl rebuilds that object whenever
 * the pathname changes. So the push changed the dependency that triggered it:
 * navigate → pathname changes → new router identity → effect re-runs → status
 * is still `not_authenticated`, because the guard stays mounted through the
 * transition → push again. One visit to a protected route sent three
 * consecutive requests to /login, and the nested updates tripped React's
 * "Maximum update depth exceeded" in whatever the destination page was
 * rendering — reported against `<LandingHeader>` and caught by the public
 * route's error boundary, nowhere near the guard that caused it.
 *
 * These tests drive the rule the way the effect does: repeatedly, with the
 * decision carried between passes.
 */

/** Runs the effect's logic N times, as a re-render storm would. */
function drive(statuses: AuthStatus[]): string[] {
  const pushed: string[] = []
  let remembered: string | null = null

  for (const status of statuses) {
    const decision = resolveRedirect(status, remembered)
    remembered = decision.remember
    if (decision.redirectTo) pushed.push(decision.redirectTo)
  }

  return pushed
}

describe('resolveRedirect', () => {
  it('pushes once however many times the effect re-runs', () => {
    expect(drive(Array(20).fill('not_authenticated'))).toEqual(['/login'])
  })

  it('never pushes for a status that is allowed through', () => {
    expect(drive(['authorized', 'loading', 'subscription_error', 'authorized'])).toEqual([])
  })

  it('does not re-arm when loading reappears mid-transition', () => {
    // Auth re-resolving, or a background subscription refetch, flips `loading`
    // back on while the guard is still mounted and still navigating. Treating
    // that as "decision withdrawn" pushed a second time — observed as two
    // /login requests for one visit.
    expect(
      drive(['not_authenticated', 'loading', 'not_authenticated', 'loading'])
    ).toEqual(['/login'])
  })

  it('sends each unhappy status to its own destination', () => {
    expect(drive(['not_authenticated'])).toEqual(['/login'])
    expect(drive(['email_not_verified'])).toEqual(['/login'])
    expect(drive(['payment_required'])).toEqual(['/home'])
    expect(drive(['subscription_expired'])).toEqual(['/billing'])
    expect(drive(['subscription_past_due'])).toEqual(['/billing'])
  })

  it('redirects again when the status recovers and then fails afresh', () => {
    // A session that expires mid-visit still has to be caught. The guard is
    // allowed to forget, it just is not allowed to repeat itself.
    expect(
      drive(['not_authenticated', 'not_authenticated', 'authorized', 'not_authenticated'])
    ).toEqual(['/login', '/login'])
  })

  it('re-pushes when the destination changes without passing through authorized', () => {
    // Two different refusals in a row are two different decisions.
    expect(drive(['not_authenticated', 'payment_required'])).toEqual(['/login', '/home'])
  })

  it('routes payment_required to /home, not the workspace-creation form', () => {
    // Free-plan users own a workspace but have no Stripe subscription; sending
    // them to /workspace/new asks them to build a second one.
    expect(REDIRECT_MAP.payment_required).toBe('/home')
  })
})
