import { isInternalEmail } from '@/lib/analytics'

/**
 * Guards the internal-account list that keeps our own usage out of analytics.
 *
 * This matters more than it looks: without it, internal accounts are counted with
 * everyone else, and every engagement number includes the people building the product.
 *
 * The same addresses are also configured as PostHog `test_account_filters` at
 * the project level. These are two halves of one rule: the project filter
 * covers insights and dashboards, this covers raw event capture (and so the
 * signal scouts and the Signal Bridge routine, which query events directly and
 * ignore the project filter entirely). If you change one, change the other.
 */
describe('isInternalEmail', () => {
  it('matches every address on the company domain', () => {
    expect(isInternalEmail('tester-1@example.com')).toBe(true)
    expect(isInternalEmail('staff@polynode.co')).toBe(true)
    expect(isInternalEmail('anyone@polynode.co')).toBe(true)
  })

  it('matches the explicitly listed personal addresses', () => {
    expect(isInternalEmail('iker.gonzalez@antwork.io')).toBe(true)
    expect(isInternalEmail('internal-2@example.com')).toBe(true)
    expect(isInternalEmail('internal-3@example.com')).toBe(true)
  })

  it('is case and whitespace insensitive', () => {
    // Firebase and Stripe do not agree on casing, and a trailing space from a
    // paste would otherwise let an internal session through.
    expect(isInternalEmail('  iker.gonzalez@antwork.io ')).toBe(true)
    expect(isInternalEmail('tester-1@example.com')).toBe(true)
  })

  it('does not match real customers', () => {
    // Customer-shaped placeholders, including one that shares a provider with
    // an internal address and one whose domain merely contains the company name.
    expect(isInternalEmail('customer-1@example.com')).toBe(false)
    expect(isInternalEmail('customer-2@example.com')).toBe(false)
    expect(isInternalEmail('someone@notpolynode.com')).toBe(false)
  })

  it('does not match a lookalike domain suffix', () => {
    // `endsWith('@polynode.co')` must not be satisfied by a different domain
    // that merely ends in the same characters.
    expect(isInternalEmail('someone@evil-polynode.co')).toBe(false)
  })

  it('treats missing or non-string values as external', () => {
    // properties.email is typed `unknown` at the call site; a missing email
    // must never opt a real user out of capture.
    expect(isInternalEmail(undefined)).toBe(false)
    expect(isInternalEmail(null)).toBe(false)
    expect(isInternalEmail('')).toBe(false)
    expect(isInternalEmail(42)).toBe(false)
  })
})
