import { isTokenExpired, getTokenHealthStatus } from '@/lib/platforms/common/token-utils';
import type { SocialAccount } from '@/types/database';

const NOW = new Date('2026-07-01T00:00:00.000Z').getTime();
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

// Build a minimal SocialAccount for the fields these helpers read.
function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    platform: 'x',
    accountName: 'test-account',
    accessToken: 'tok',
    ...overrides,
  } as SocialAccount;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('isTokenExpired', () => {
  it('returns false when the token expires well beyond the buffer', () => {
    // x buffer is 90 min; expiry 200 min out is safe.
    expect(isTokenExpired(account({ expiresAt: new Date(NOW + 200 * MIN) }))).toBe(false);
  });

  it('returns true when the token expires within the platform buffer', () => {
    // 30 min out < 90 min x buffer → needs refresh.
    expect(isTokenExpired(account({ expiresAt: new Date(NOW + 30 * MIN) }))).toBe(true);
  });

  it('returns true for an already-expired token', () => {
    expect(isTokenExpired(account({ expiresAt: new Date(NOW - 10 * MIN) }))).toBe(true);
  });

  it('honors an explicit buffer override', () => {
    // With a 5-min buffer, a 30-min-out token is NOT considered expiring.
    expect(isTokenExpired(account({ expiresAt: new Date(NOW + 30 * MIN) }), 5)).toBe(false);
    // With a 60-min buffer, the same token IS expiring.
    expect(isTokenExpired(account({ expiresAt: new Date(NOW + 30 * MIN) }), 60)).toBe(true);
  });

  it('accepts a Firestore-Timestamp-like expiresAt (toDate())', () => {
    const ts = { toDate: () => new Date(NOW + 200 * MIN) } as unknown as SocialAccount['expiresAt'];
    expect(isTokenExpired(account({ expiresAt: ts }))).toBe(false);
  });

  it('throws when expiresAt is missing', () => {
    expect(() => isTokenExpired(account({ expiresAt: undefined }))).toThrow(/expiresAt/);
  });
});

describe('getTokenHealthStatus', () => {
  it('returns a pre-set tokenHealthStatus verbatim', () => {
    expect(
      getTokenHealthStatus(account({ tokenHealthStatus: 'expiring_soon' }))
    ).toBe('expiring_soon');
  });

  it('returns needs_reconnection when there is no access token', () => {
    expect(getTokenHealthStatus(account({ accessToken: undefined }))).toBe('needs_reconnection');
  });

  it('returns healthy for a token far from expiry', () => {
    expect(getTokenHealthStatus(account({ expiresAt: new Date(NOW + 30 * DAY) }))).toBe('healthy');
  });

  it('returns expiring_soon within 7 days of expiry', () => {
    expect(getTokenHealthStatus(account({ expiresAt: new Date(NOW + 3 * DAY) }))).toBe('expiring_soon');
  });

  it('returns expired for a past token that has a refresh token (refreshable platform)', () => {
    expect(
      getTokenHealthStatus(account({ expiresAt: new Date(NOW - 1 * DAY), refreshToken: 'r' }))
    ).toBe('expired');
  });

  it('returns needs_reconnection for a past token with no refresh token', () => {
    expect(
      getTokenHealthStatus(account({ expiresAt: new Date(NOW - 1 * DAY), refreshToken: undefined }))
    ).toBe('needs_reconnection');
  });

  it('returns needs_reconnection for an expired instagram/threads token even with a refresh token', () => {
    expect(
      getTokenHealthStatus(
        account({ platform: 'instagram', expiresAt: new Date(NOW - 1 * DAY), refreshToken: 'r' })
      )
    ).toBe('needs_reconnection');
    expect(
      getTokenHealthStatus(
        account({ platform: 'threads', expiresAt: new Date(NOW - 1 * DAY), refreshToken: 'r' })
      )
    ).toBe('needs_reconnection');
  });

  it('throws when expiresAt is missing and no status is cached', () => {
    expect(() => getTokenHealthStatus(account({ expiresAt: undefined }))).toThrow(/expiresAt/);
  });
});
