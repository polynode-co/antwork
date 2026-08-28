import { accountInitials } from '@/lib/socials/account-initials'

/**
 * One malformed account must not take down the connections page.
 *
 * `accountInitials(account.accountName)` ran `name.length` on an undefined name and
 * threw inside a `.map`, so the route error boundary replaced the entire page
 * with "Something went wrong" — every other connected account included.
 *
 * The document that caused it came from a real defect (a Facebook batch was
 * parked as a `{ accountType: 'page' }` stub with no name, no id and no
 * tokens), fixed separately. This is the second line: names come from OAuth
 * providers, so a missing one will always be possible.
 */
describe('accountInitials', () => {
  it('does not throw on a document with no name', () => {
    expect(() => accountInitials(undefined)).not.toThrow()
    expect(() => accountInitials(null)).not.toThrow()
    expect(accountInitials(undefined)).toBe('?')
    expect(accountInitials('')).toBe('?')
    expect(accountInitials('   ')).toBe('?')
  })

  it('shows short names whole and long names initialled', () => {
    expect(accountInitials('AB')).toBe('AB')
    expect(accountInitials('x')).toBe('X')
    expect(accountInitials('Polynode')).toBe('P')
    expect(accountInitials('  antwork')).toBe('A')
  })
})
