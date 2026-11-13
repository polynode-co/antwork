import { existsSync, readFileSync } from 'node:fs'
import { isSelfHosted, selfHostedRedirect, MARKETING_ROUTES } from '@/lib/self-hosted'

describe('self-hosting switch', () => {
  it('is off unless ANTWORK_SELF_HOSTED says so', () => {
    expect(isSelfHosted({})).toBe(false)
    expect(isSelfHosted({ ANTWORK_SELF_HOSTED: '' })).toBe(false)
    expect(isSelfHosted({ ANTWORK_SELF_HOSTED: 'false' })).toBe(false)
    expect(isSelfHosted({ ANTWORK_SELF_HOSTED: 'true' })).toBe(true)
    expect(isSelfHosted({ ANTWORK_SELF_HOSTED: ' TRUE ' })).toBe(true)
    expect(isSelfHosted({ ANTWORK_SELF_HOSTED: '1' })).toBe(true)
  })

  it('sends home to sign-in, keeping the locale', () => {
    expect(selfHostedRedirect('/')).toBe('/login')
    expect(selfHostedRedirect('/es')).toBe('/es/login')
    expect(selfHostedRedirect('/es/')).toBe('/es/login')
    expect(selfHostedRedirect('/en')).toBe('/en/login')
  })

  it.each(['/pricing', '/blog', '/blog/some-post', '/compare/buffer', '/automate/claude-instagram', '/live', '/es/pricing', '/tools/thread-maker'])(
    'turns off marketing route %s',
    (path) => {
      expect(selfHostedRedirect(path)).toMatch(/\/login$/)
    }
  )

  it.each(['/login', '/home', '/workspace/abc', '/docs', '/docs/mcp', '/privacy', '/terms', '/oauth/consent', '/auth/action', '/connect/x', '/client/tok', '/es/login', '/pricingx', '/blogroll'])(
    'leaves %s alone',
    (path) => {
      expect(selfHostedRedirect(path)).toBeNull()
    }
  )

  it('lists only routes that exist', () => {
    for (const route of MARKETING_ROUTES) {
      expect(existsSync(`src/app/[locale]/(public)/${route}`)).toBe(true)
    }
  })

  it('is wired into the proxy before the locale rewrite', () => {
    const proxy = readFileSync('src/proxy.ts', 'utf8')
    const hook = proxy.indexOf('selfHostedRedirect(pathname)')
    expect(hook).toBeGreaterThan(-1)
    expect(hook).toBeLessThan(proxy.indexOf('intlMiddleware(request)'))
  })
})
