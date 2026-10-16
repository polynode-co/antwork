import { withReturnUrl } from '@/lib/auth-redirect'
import { safeReturnPath, splitLocalePrefix } from '@/lib/safe-return-url'
import { locales } from '@/i18n/config'

const ORIGIN = 'https://antwork.io'

// The whole signed-out detour: AuthGuard → /login?returnUrl → sign-in →
// router.push(href, { locale }). Search params arrive decoded once, as
// `useSearchParams().get` hands them over.
function roundTrip(currentPath: string) {
  const loginHref = withReturnUrl('/login', currentPath)
  const raw = new URL(loginHref, ORIGIN).searchParams.get('returnUrl')
  return splitLocalePrefix(safeReturnPath(raw, ORIGIN), locales)
}

describe('withReturnUrl', () => {
  it('carries the requested path and query to /login', () => {
    expect(withReturnUrl('/login', '/es/home?setup=Claude')).toBe(
      `/login?returnUrl=${encodeURIComponent('/es/home?setup=Claude')}`
    )
  })

  it('leaves every other redirect target alone', () => {
    expect(withReturnUrl('/billing', '/workspace/abc/posts')).toBe('/billing')
    expect(withReturnUrl('/home', '/workspace/abc/posts')).toBe('/home')
  })

  it('does not point /login at itself or carry a missing path', () => {
    expect(withReturnUrl('/login', '/es/login?returnUrl=x')).toBe('/login')
    expect(withReturnUrl('/login', '/login')).toBe('/login')
    expect(withReturnUrl('/login', null)).toBe('/login')
  })
})

describe('splitLocalePrefix', () => {
  it('splits a known locale prefix off', () => {
    expect(splitLocalePrefix('/es/home?setup=Claude', locales)).toEqual({ href: '/home?setup=Claude', locale: 'es' })
    expect(splitLocalePrefix('/es', locales)).toEqual({ href: '/', locale: 'es' })
    expect(splitLocalePrefix('/es?x=1', locales)).toEqual({ href: '/?x=1', locale: 'es' })
  })

  it('leaves locale-free paths (the email links) to the current locale', () => {
    expect(splitLocalePrefix('/home?connect=x', locales)).toEqual({ href: '/home?connect=x' })
    expect(splitLocalePrefix('/estimate', locales)).toEqual({ href: '/estimate' })
  })
})

describe('signed-out deep link round trip', () => {
  it('keeps the consent step param and the Spanish locale (2026-10-13)', () => {
    expect(roundTrip('/es/home?setup=Claude')).toEqual({ href: '/home?setup=Claude', locale: 'es' })
  })

  it('keeps a client name with a space', () => {
    expect(roundTrip('/home?setup=Claude%20Code')).toEqual({ href: '/home?setup=Claude%20Code' })
  })

  it('keeps the lifecycle email ?to= links', () => {
    expect(roundTrip('/es/home?to=posts&utm_source=email')).toEqual({
      href: '/home?to=posts&utm_source=email',
      locale: 'es',
    })
    expect(roundTrip('/home?to=connections')).toEqual({ href: '/home?to=connections' })
  })

  it('keeps the compose deep link the MCP tools return, focus included', () => {
    expect(roundTrip('/workspace/w1/compose?postId=p1&focus=settings')).toEqual({
      href: '/workspace/w1/compose?postId=p1&focus=settings',
    })
    expect(roundTrip('/es/workspace/w1/compose?postId=p1&focus=media')).toEqual({
      href: '/workspace/w1/compose?postId=p1&focus=media',
      locale: 'es',
    })
  })
})
