import { resolveAuthActionForward } from '@/lib/auth-action-link'

/**
 * Firebase delivers magic sign-in links to our custom action URL
 * (`/verify-email`), which rejected anything but `mode=verifyEmail`, so an
 * email sign-in ended on "Something went wrong verifying your email".
 * These cases are the real link shape.
 */

const ORIGIN = 'https://antwork.io'

function link(params: Record<string, string>): string {
  return `?${new URLSearchParams(params).toString()}`
}

const SIGN_IN = {
  apiKey: 'AIzaTest',
  mode: 'signIn',
  oobCode: 'abc123',
  continueUrl: 'https://antwork.io/auth/finish',
  lang: 'en',
}

describe('resolveAuthActionForward', () => {
  it('forwards a magic sign-in link to the finish page with its action params', () => {
    const forward = resolveAuthActionForward(link(SIGN_IN), ORIGIN)
    expect(forward).not.toBeNull()
    const url = new URL(forward!, ORIGIN)
    expect(url.pathname).toBe('/auth/finish')
    expect(url.searchParams.get('apiKey')).toBe('AIzaTest')
    expect(url.searchParams.get('oobCode')).toBe('abc123')
    expect(url.searchParams.get('mode')).toBe('signIn')
    expect(url.searchParams.get('lang')).toBe('en')
    expect(url.searchParams.has('continueUrl')).toBe(false)
  })

  it("keeps the continueUrl's own params, such as returnUrl", () => {
    const forward = resolveAuthActionForward(
      link({ ...SIGN_IN, continueUrl: 'https://antwork.io/auth/finish?returnUrl=%2Foauth%2Fconsent&website=x.com' }),
      ORIGIN,
    )
    const url = new URL(forward!, ORIGIN)
    expect(url.pathname).toBe('/auth/finish')
    expect(url.searchParams.get('returnUrl')).toBe('/oauth/consent')
    expect(url.searchParams.get('website')).toBe('x.com')
    expect(url.searchParams.get('oobCode')).toBe('abc123')
  })

  it('ignores a continueUrl on another origin', () => {
    const forward = resolveAuthActionForward(
      link({ ...SIGN_IN, continueUrl: 'https://evil.example/steal' }),
      ORIGIN,
    )
    expect(forward!.startsWith('/auth/finish?')).toBe(true)
  })

  it('falls back to the finish page without a continueUrl', () => {
    const { continueUrl: _omit, ...rest } = SIGN_IN
    const forward = resolveAuthActionForward(link(rest), ORIGIN)
    expect(forward!.startsWith('/auth/finish?')).toBe(true)
  })

  it('leaves verification links to the verify-email page', () => {
    expect(resolveAuthActionForward(link({ ...SIGN_IN, mode: 'verifyEmail' }), ORIGIN)).toBeNull()
  })

  it('does not forward a sign-in link with no code', () => {
    const { oobCode: _omit, ...rest } = SIGN_IN
    expect(resolveAuthActionForward(link(rest), ORIGIN)).toBeNull()
  })
})
