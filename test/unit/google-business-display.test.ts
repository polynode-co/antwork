/**
 * A Google Business Profile location has no handle. Its address is shown
 * under its name without "@", and an account connected before the address
 * moved out of `accountHandle` (2026-10-31) never renders as "@<address>".
 */
import type { SocialAccount } from '@/types/database'
import { accountSubtitle, displayHandle } from '@/lib/platforms/display-handle'
import { PLATFORM_BRAND } from '@/components/socials/platform-brand'

const location = (extra: Partial<SocialAccount> = {}) =>
  ({
    platform: 'google_business',
    accountId: '10',
    accountName: 'Example Advisors',
    accountHandle: '',
    googleBusinessAddress: '1 Example Square, 2B, Bilbao',
    ...extra,
  }) as SocialAccount

describe('a Business Profile location under its name', () => {
  it('shows the address, without "@"', () => {
    expect(accountSubtitle(location())).toBe('1 Example Square, 2B, Bilbao')
  })

  it('never shows an address stored as the handle by an earlier connect', () => {
    const old = location({ accountHandle: '1 example square, 2B, Bilbao', googleBusinessAddress: undefined })
    expect(displayHandle(old)).toBeNull()
    expect(accountSubtitle(old)).toBeNull()
  })

  it('leaves other platforms as @handle, and says nothing when it repeats the name', () => {
    const x = { platform: 'x', accountId: '1', accountName: 'Iker', accountHandle: 'example_founder' } as SocialAccount
    expect(accountSubtitle(x)).toBe('@example_founder')
    expect(accountSubtitle({ ...x, accountHandle: '@example_f' })).toBe('@example_f')
    expect(accountSubtitle({ ...x, accountHandle: 'Iker' })).toBeNull()
  })

  it('has a short name for the narrow connect tile', () => {
    expect(PLATFORM_BRAND.google_business.short).toBe('Google Business')
  })
})
