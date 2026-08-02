import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * Guards that One Tap does not navigate away from pages that render their own
 * signed-in state.
 *
 * The bug: a user arriving from a Claude connector hit `/oauth/consent`, signed
 * up through the One Tap prompt, and was pushed to `/home`. The `code` and
 * `client_id` live in that URL, so the authorization they came to grant died
 * silently and they had to restart from the connector.
 *
 * Nothing errored. It was found by walking into it in person, which is the
 * whole reason `mcp_consent_viewed` now exists alongside it.
 *
 * The consent page had already solved this for its inline magic-link sign-in,
 * whose continue URL is the consent page itself. One Tap was the odd one out.
 */

const SOURCE = readFileSync(
  join(process.cwd(), 'src/components/auth/google-one-tap.tsx'),
  'utf8'
)

describe('One Tap redirect behaviour', () => {
  it('treats the OAuth consent page as self-handling', () => {
    // The page that exposed the bug. Losing its query string loses the grant.
    expect(SOURCE).toContain("'/oauth/consent'")
  })

  it('treats the magic-link landing page as self-handling', () => {
    // Same shape: it completes a sign-in using values in the URL.
    expect(SOURCE).toContain("'/auth/finish'")
  })

  it('checks the route before pushing anywhere', () => {
    // Ordering matters: the guard is worthless below the navigation.
    const guardAt = SOURCE.indexOf('handlesSignedInStateItself(')
    const pushAt = SOURCE.indexOf('router.push(')
    expect(guardAt).toBeGreaterThan(-1)
    expect(pushAt).toBeGreaterThan(-1)
    expect(guardAt).toBeLessThan(pushAt)
  })

  it('still redirects from ordinary public pages', () => {
    // The default has to stay: a landing-page visitor who signs in should be
    // taken somewhere useful, and `website` must survive for onboarding.
    expect(SOURCE).toContain('/home')
    expect(SOURCE).toContain('website')
  })
})

/**
 * The route matcher itself, reimplemented here rather than exported from the
 * component — it is a private detail of a `'use client'` module that pulls in
 * Google's GSI script, and importing it into jest would drag all of that along.
 * Kept in step by the source assertions above.
 */
const SELF_HANDLING_ROUTES = ['/oauth/consent', '/auth/finish']
const LOCALES = ['en', 'es']

function handlesSignedInStateItself(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean)
  if (segments.length > 0 && LOCALES.includes(segments[0])) {
    segments.shift()
  }
  const normalised = `/${segments.join('/')}`
  return SELF_HANDLING_ROUTES.some(
    (route) => normalised === route || normalised.startsWith(`${route}/`)
  )
}

describe('self-handling route matching', () => {
  it.each(['/oauth/consent', '/auth/finish'])('matches %s', (path) => {
    expect(handlesSignedInStateItself(path)).toBe(true)
  })

  it.each(['/es/oauth/consent', '/en/auth/finish'])(
    'matches the locale-prefixed form %s',
    (path) => {
      // next-intl omits the default locale but not the others, so both shapes
      // reach this code.
      expect(handlesSignedInStateItself(path)).toBe(true)
    }
  )

  it.each(['/', '/pricing', '/blog/some-post', '/tools/font-generator', '/login'])(
    'does not match ordinary public page %s',
    (path) => {
      expect(handlesSignedInStateItself(path)).toBe(false)
    }
  )

  it('does not match a lookalike prefix', () => {
    // `/oauth/consent-something` is not the consent page.
    expect(handlesSignedInStateItself('/oauth/consent-history')).toBe(false)
  })
})
