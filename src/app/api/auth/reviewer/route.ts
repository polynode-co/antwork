import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'

import { getAdminAuth } from '@/lib/firebase-admin'
import { serverErrorResponse } from '@/lib/api-error'
import { limitByIp } from '@/lib/ip-rate-limit'

/**
 * Sign-in for app-directory reviewers, and for nothing else.
 *
 * Antwork is passwordless (Google popup, Google One Tap, email magic link), so
 * there is no credential we can hand a third party. Sharing the Google account
 * password does not work either: Google challenges an unfamiliar device and IP
 * with "verify it's you" regardless of 2SV, and resolves it by mailing a code
 * to a recovery address the reviewer cannot read. Workspace can only suppress
 * that for 10 minutes at a time, which is no use for a review that happens on
 * someone else's schedule, and every app directory asks for a way in.
 *
 * So: a shared secret that mints a Firebase custom token for one fixed UID.
 *
 * The constraints that keep this from being a general backdoor:
 *   - The UID comes from the environment, NOT from the request. The secret can
 *     only ever produce the one reviewer account. A caller holding it cannot
 *     name a different user, so this is not an impersonation endpoint.
 *   - Both env vars must be set or the route 404s, so it does not exist at all
 *     in an environment that has not deliberately turned it on.
 *   - The comparison is length-checked and constant-time.
 *   - Guesses are rate-limited by IP (`ATTEMPTS`). A reviewer signs in a
 *     handful of times; anything past that is someone guessing the secret.
 *   - Rotate by adding a Secret Manager version; revoke by emptying it.
 *
 * The reviewer account should hold demo data only. Anyone with the secret has
 * that account completely, which is the intended trade — it is what a reviewer
 * needs in order to review.
 */

export const dynamic = 'force-dynamic'

/** Sign-in attempts one IP may make per window. */
const ATTEMPTS = { count: 10, windowMs: 15 * 60 * 1000 }

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  // timingSafeEqual throws on a length mismatch, and that throw would itself
  // leak the expected length through the error path. Check length first.
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function POST(request: NextRequest) {
  const expected = process.env.REVIEWER_ACCESS_SECRET
  const uid = process.env.REVIEWER_ACCESS_UID

  // Absent config is "this route does not exist", not "misconfigured" — a 500
  // here would advertise the endpoint to anyone probing for it.
  if (!expected || !uid) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // After the config check, so a route that is off still answers 404 only.
  const limited = limitByIp(request.headers, 'reviewer-signin', ATTEMPTS)
  if (limited) {
    console.warn('[reviewer-signin] rate limited')
    return limited
  }

  try {
    // error-reporting: log-only — a malformed body is an unauthenticated
    // caller sending junk, which the 401 below already answers.
    const body = await request.json().catch(() => null)
    const token = typeof body?.token === 'string' ? body.token : ''

    if (!token || !secretMatches(token, expected)) {
      // Log tier, deliberately. A wrong or absent secret is a real-world
      // outcome, not a line of our code anyone would change in response.
      console.warn('[reviewer-signin] rejected: bad or missing secret')
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 })
    }

    const customToken = await getAdminAuth().createCustomToken(uid)
    console.info('[reviewer-signin] issued a custom token for the reviewer account')

    return NextResponse.json({ customToken })
  } catch (error) {
    return serverErrorResponse(error, 'api.auth.reviewer', {
      body: { error: 'Failed to create reviewer session' },
    })
  }
}
