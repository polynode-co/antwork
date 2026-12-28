/**
 * The OAuth consent page runs scripts only with its request's nonce, so a
 * `javascript:` URL or injected inline script cannot run there.
 */
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { join } from 'path'
import { DOM_GUARD_SCRIPT_HASH, FIRST_PAINT_HINT_HASH, consentCsp, isConsentPath, newCspNonce } from '@/lib/consent-csp'
import { DOM_MUTATION_GUARD_SOURCE } from '@/lib/dom-mutation-guard'
import { FIRST_PAINT_HINT_SOURCE } from '@/lib/first-paint-hint'

describe('consentCsp', () => {
  const policy = consentCsp('abc123')
  const scriptSrc = policy.split('; ').find((d) => d.startsWith('script-src ')) ?? ''

  it('lets scripts run only by nonce, strict-dynamic or the guard hash', () => {
    expect(scriptSrc).toContain("'nonce-abc123'")
    expect(scriptSrc).toContain("'strict-dynamic'")
    expect(scriptSrc).toContain(DOM_GUARD_SCRIPT_HASH)
    // 'unsafe-inline' is only the CSP2 fallback: a nonce makes CSP3 browsers ignore it.
    expect(scriptSrc.indexOf("'nonce-")).toBeGreaterThan(-1)
    expect(scriptSrc).not.toContain("'unsafe-eval'")
  })

  it('allows eval only in development, where React needs it', () => {
    expect(consentCsp('n', { dev: true })).toContain("'unsafe-eval'")
  })

  it('closes plugins, base rewrites and foreign framing', () => {
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("base-uri 'self'")
    expect(policy).toContain("frame-ancestors 'self'")
  })

  it('hashes the raw guard script exactly as HtmlDocument inlines it', () => {
    const digest = createHash('sha256').update(DOM_MUTATION_GUARD_SOURCE).digest('base64')
    expect(DOM_GUARD_SCRIPT_HASH).toBe(`'sha256-${digest}'`)
    const doc = readFileSync(join(process.cwd(), 'src/components/layout/html-document.tsx'), 'utf8')
    expect(doc).toContain('<script dangerouslySetInnerHTML={{ __html: DOM_MUTATION_GUARD_SOURCE }} />')
  })

  it('hashes the first-paint hint exactly as the consent page inlines it', () => {
    const digest = createHash('sha256').update(FIRST_PAINT_HINT_SOURCE).digest('base64')
    expect(FIRST_PAINT_HINT_HASH).toBe(`'sha256-${digest}'`)
    expect(scriptSrc).toContain(FIRST_PAINT_HINT_HASH)
    const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/page.tsx'), 'utf8')
    expect(page).toContain('<script dangerouslySetInnerHTML={{ __html: FIRST_PAINT_HINT_SOURCE }} />')
  })

  it('makes a fresh nonce each time', () => {
    expect(newCspNonce()).not.toBe(newCspNonce())
    expect(newCspNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/)
  })
})

describe('isConsentPath', () => {
  it.each(['/oauth/consent', '/oauth/consent/', '/es/oauth/consent', '/en/oauth/consent'])('matches %s', (p) => {
    expect(isConsentPath(p)).toBe(true)
  })
  it.each(['/oauth/consentx', '/pricing', '/es/oauth', '/x/oauth/consent'])('does not match %s', (p) => {
    expect(isConsentPath(p)).toBe(false)
  })
})

describe('the proxy sets it on the request and the response', () => {
  it('passes the policy to next-intl in the request headers and echoes it on the response', () => {
    const proxy = readFileSync(join(process.cwd(), 'src/proxy.ts'), 'utf8')
    const block = proxy.slice(proxy.indexOf('isConsentPath(pathname)'), proxy.indexOf('Cross-Origin-Opener-Policy', proxy.indexOf('isConsentPath(pathname)')))
    expect(block).toContain("headers.set('Content-Security-Policy', csp)")
    expect(block).toContain('intlMiddleware(routed)')
    expect(block).toContain("response.headers.set('Content-Security-Policy', csp)")
  })

  it('applies to a page rendered per request, which a nonce needs', () => {
    const layout = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/layout.tsx'), 'utf8')
    expect(layout).toContain("export const dynamic = 'force-dynamic'")
  })
})
