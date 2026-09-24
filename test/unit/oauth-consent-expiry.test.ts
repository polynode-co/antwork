import { msUntilConsentExpiry } from '@/lib/oauth-consent-expiry'

describe('msUntilConsentExpiry', () => {
  const now = 1_790_000_000_000

  it('returns the time left before the request dies', () => {
    expect(msUntilConsentExpiry(String(now / 1000 + 600), now)).toBe(600_000)
  })

  it('clamps at zero once the deadline has passed, so the page swaps immediately', () => {
    // The magic-link round trip lands back here with the original query; if it
    // took longer than ten minutes the restart screen must show on arrival.
    expect(msUntilConsentExpiry(String(now / 1000 - 5), now)).toBe(0)
  })

  it.each([null, '', 'soon', '12.5', '-3', '1e12'])('refuses to guess from %p', (param) => {
    expect(msUntilConsentExpiry(param, now)).toBeNull()
  })
})
