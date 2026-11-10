import { isBrandNewAuthUser, isNewlyCreatedAuthUser } from '@/lib/auth-metadata'

describe('isNewlyCreatedAuthUser', () => {
  it('is true when Firebase stamps creation and first sign-in identically', () => {
    const t = 'Fri, 01 Aug 2026 16:02:57 GMT'
    expect(isNewlyCreatedAuthUser({ creationTime: t, lastSignInTime: t })).toBe(true)
  })

  it('is false for a returning user', () => {
    expect(
      isNewlyCreatedAuthUser({
        creationTime: 'Fri, 01 Aug 2026 16:02:57 GMT',
        lastSignInTime: 'Sat, 02 Aug 2026 09:14:00 GMT',
      })
    ).toBe(false)
  })

  it('tolerates equivalent timestamps written in different formats', () => {
    expect(
      isNewlyCreatedAuthUser({
        creationTime: 'Fri, 01 Aug 2026 16:02:57 GMT',
        lastSignInTime: '2026-08-01T16:02:57.000Z',
      })
    ).toBe(true)
  })

  describe('degrades to "not new" rather than mis-attributing', () => {
    it.each([
      ['undefined metadata', undefined],
      ['empty metadata', {}],
      ['only creationTime', { creationTime: 'Fri, 01 Aug 2026 16:02:57 GMT' }],
      ['only lastSignInTime', { lastSignInTime: 'Fri, 01 Aug 2026 16:02:57 GMT' }],
      ['unparseable values', { creationTime: 'not a date', lastSignInTime: 'not a date' }],
    ])('returns false for %s', (_label, metadata) => {
      expect(isNewlyCreatedAuthUser(metadata)).toBe(false)
    })
  })

  it('does not treat a one-second difference as a new account', () => {
    // Guards against loosening this into a tolerance window: a returning user
    // signing in must never be re-attributed to the page they landed on.
    expect(
      isNewlyCreatedAuthUser({
        creationTime: '2026-08-01T16:02:57.000Z',
        lastSignInTime: '2026-08-01T16:02:58.000Z',
      })
    ).toBe(false)
  })
})

describe('isBrandNewAuthUser: who the first-account step is for (2026-11-10)', () => {
  const now = Date.parse('2026-11-10T12:00:00Z')
  it('a signup from today is brand new, even after signing in again', () => {
    expect(isBrandNewAuthUser({ creationTime: 'Tue, 10 Nov 2026 09:00:00 GMT', lastSignInTime: 'Tue, 10 Nov 2026 11:00:00 GMT' }, now)).toBe(true)
  })
  it('an account older than a day is not', () => {
    expect(isBrandNewAuthUser({ creationTime: 'Sat, 07 Nov 2026 09:00:00 GMT' }, now)).toBe(false)
  })
  it('missing or unreadable metadata is not', () => {
    expect(isBrandNewAuthUser(undefined, now)).toBe(false)
    expect(isBrandNewAuthUser({ creationTime: 'nonsense' }, now)).toBe(false)
  })
})
