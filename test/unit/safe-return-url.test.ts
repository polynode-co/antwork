import { safeReturnPath } from '@/lib/safe-return-url'

const ORIGIN = 'https://antwork.io'

describe('safeReturnPath', () => {
  it('keeps a relative path with its query', () => {
    expect(safeReturnPath('/home?connect=instagram', ORIGIN)).toBe('/home?connect=instagram')
    expect(safeReturnPath(encodeURIComponent('/workspace/abc/connections'), ORIGIN)).toBe('/workspace/abc/connections')
  })

  it('keeps an absolute URL on our own origin as a path (the consent page)', () => {
    const consent = 'https://antwork.io/oauth/consent?client_id=x&state=y'
    expect(safeReturnPath(encodeURIComponent(consent), ORIGIN)).toBe('/oauth/consent?client_id=x&state=y')
  })

  it('refuses another origin, protocol-relative and script URLs', () => {
    for (const bad of ['https://evil.com/x', '//evil.com/x', 'javascript:alert(1)', 'http://antwork.io/x', 'https://antwork.io.evil.com/']) {
      expect(safeReturnPath(bad, ORIGIN)).toBe('/home')
    }
  })

  it('falls back on empty or malformed input', () => {
    expect(safeReturnPath(null, ORIGIN)).toBe('/home')
    expect(safeReturnPath('%E0%A4%A', ORIGIN)).toBe('/home')
  })
})
