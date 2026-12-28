/**
 * The consent page checks the callback's `redirect_uri` before it navigates,
 * with the same rule agent-service applies at registration, /authorize and the
 * callback (`agent-service/app/oauth/redirect_uri.py`).
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { NATIVE_APP_SCHEMES, isAllowedRedirectUri } from '@/lib/oauth-redirect-uri'

const ALLOWED = [
  'https://claude.ai/api/mcp/auth_callback?code=a&state=b',
  'https://chatgpt.com/connector_platform_oauth_redirect?code=a',
  'http://localhost:33418/callback?code=a',
  'http://127.0.0.1:6274/oauth/callback?code=a',
  'http://[::1]:8080/cb?code=a',
  'cursor://anysphere.cursor-mcp/oauth/callback?code=a',
  'vscode://vscode.github-authentication/did-authenticate?code=a',
  'com.example.app:/oauth2redirect?code=a',
]

const REFUSED = [
  'javascript:alert(1)//?code=a',
  'javascript://example.com/%0aalert(1)?code=a',
  'JavaScript://example.com/%0Aalert(1)',
  'java\tscript://example.com/%0aalert(1)',
  ' javascript://example.com/%0aalert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript://example.com/msgbox',
  'file:///etc/passwd',
  'blob:https://antwork.io/uuid',
  'about:blank',
  'ms-msdt://id',
  'ftp://example.com/cb',
  'http://example.com/cb',
  'http://localhost.example.com/cb',
  'http://localhost@example.com/cb',
  'https://client.example/cb#fragment',
  'https://client.example\\@evil.example/cb',
  'relative/path',
  '',
]

describe('isAllowedRedirectUri', () => {
  it.each(ALLOWED)('allows %s', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(true)
  })

  it.each(REFUSED)('refuses %j', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(false)
  })

  it('refuses a value that is not a string', () => {
    expect(isAllowedRedirectUri(undefined)).toBe(false)
    expect(isAllowedRedirectUri({ href: 'https://ok.example' })).toBe(false)
  })
})

describe('the native app schemes match agent-service', () => {
  it('lists the same schemes as redirect_uri.py', () => {
    const py = readFileSync(join(process.cwd(), 'agent-service/app/oauth/redirect_uri.py'), 'utf8')
    const block = py.slice(py.indexOf('NATIVE_APP_SCHEMES = frozenset('), py.indexOf(')', py.indexOf('NATIVE_APP_SCHEMES = frozenset(')))
    const schemes = [...block.matchAll(/"([a-z0-9.+-]+)"/g)].map((m) => m[1]).sort()
    expect(schemes.length).toBeGreaterThan(0)
    expect([...NATIVE_APP_SCHEMES].sort()).toEqual(schemes)
  })
})

describe('the consent page checks before it navigates', () => {
  it('guards window.location.href with isAllowedRedirectUri', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx'), 'utf8')
    const guard = page.indexOf('isAllowedRedirectUri(data.redirect_uri)')
    const navigate = page.indexOf('window.location.href = data.redirect_uri')
    expect(guard).toBeGreaterThan(-1)
    expect(navigate).toBeGreaterThan(guard)
  })
})
