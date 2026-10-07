import type { NextRequest, NextResponse } from 'next/server'
import { classifyAutomation } from '@/lib/automation-detection'
import {
  LANDING_COOKIE,
  LANDING_COOKIE_MAX_AGE,
  LANDING_FLAG,
  LANDING_OVERRIDE_PARAM,
  isLandingPath,
  parseLandingVariant,
} from './landing-v4'

/**
 * Proxy half of the landing experiment (see `landing-v4.ts`). Sets the `aw_lp`
 * cookie on a landing response when the visitor has none yet.
 *
 * Never throws: an assignment that fails leaves the visitor on control with no
 * cookie, which is the right place for them, and the proxy's own error path is
 * for failures that break the request.
 */

/** Visitors outside the experiment, remembered briefly so each page view does not re-ask PostHog. */
const OUT_VALUE = 'out'
const OUT_MAX_AGE = 60 * 60 * 6

/** The flag call sits in front of the first landing render, so it gets a hard ceiling. */
const FLAG_TIMEOUT_MS = 800

/**
 * Crawlers and link previewers. `classifyAutomation` deliberately leaves these
 * out because they never run posthog-js, but the proxy sees every one of them:
 * they must get control (what search engines index) and must not cost a flag
 * call per hit, since they keep no cookie. `(?<!cu)` spares CUBOT, a phone brand.
 */
const CRAWLER_UA = /(?<!cu)bot\b|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse/i

export async function assignLandingVariant(request: NextRequest, response: NextResponse): Promise<void> {
  try {
    if (!isLandingPath(request.nextUrl.pathname)) return
    // A redirect (say /en → /) is not a render; the request it points at gets assigned.
    if (response.headers.has('location')) return

    const forced = parseLandingVariant(request.nextUrl.searchParams.get(LANDING_OVERRIDE_PARAM))
    if (forced) {
      setCookie(response, forced, LANDING_COOKIE_MAX_AGE)
      return
    }

    if (request.cookies.has(LANDING_COOKIE)) return

    const userAgent = request.headers.get('user-agent') ?? ''
    if (
      !userAgent ||
      CRAWLER_UA.test(userAgent) ||
      classifyAutomation({ userAgent, webdriver: undefined, presentGlobals: [] }).isAutomated
    ) {
      return
    }

    const { getPostHogServerClient } = await import('@/lib/posthog-server-client')
    const client = getPostHogServerClient()
    if (!client) return

    const answer = await Promise.race([
      // Not the visitor's PostHog id (the server cannot see one on a first
      // visit), so no `$feature_flag_called` from here: the browser reports the
      // exposure under the real person. PostHog hashes this id for the split.
      client.getFeatureFlag(LANDING_FLAG, crypto.randomUUID(), { sendFeatureFlagEvents: false }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), FLAG_TIMEOUT_MS)),
    ])

    // undefined: PostHog did not answer in time. Try again on the next view.
    if (answer === undefined) return

    const variant = typeof answer === 'string' ? parseLandingVariant(answer) : null
    if (variant) setCookie(response, variant, LANDING_COOKIE_MAX_AGE)
    else setCookie(response, OUT_VALUE, OUT_MAX_AGE)
  } catch (error) {
    // error-reporting: log-only — a failed assignment shows control, which is correct.
    console.warn('[landing-experiment] assignment failed', error)
  }
}

function setCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(LANDING_COOKIE, value, {
    maxAge,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
  })
}
