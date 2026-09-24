/**
 * What `checkAccountHealth` answers once the wall is modelled.
 *
 * The unit under test is the second stage: `judgeAccountHealth` decides from
 * the access token and a live probe, and `applyRefreshTokenCeiling` then
 * applies the refresh token's own life on top. The API probe is stubbed to
 * succeed throughout, because the point is what happens to an account whose
 * access token is perfectly fine.
 */

import type { SocialAccount } from '@/types/database';

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toDate: () => new Date() }) } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) })),
}));

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);

/** A LinkedIn account whose ACCESS token was just refreshed: 60 days of runway. */
function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'acc1',
    platform: 'linkedin',
    accountName: 'EXAMPLE CO',
    accessToken: 'token',
    refreshToken: 'refresh',
    expiresAt: inDays(60),
    ...overrides,
  } as SocialAccount;
}

describe('an access token cannot outlive the refresh token behind it', () => {
  let checkAccountHealth: (a: SocialAccount) => Promise<{ tokenHealthStatus: string; isHealthy: boolean }>;

  beforeEach(async () => {
    jest.resetModules();
    global.fetch = jest.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    ({ checkAccountHealth } = await import('@/lib/services/connection-health-service'));
  });

  it('is healthy while the wall is far off', async () => {
    const r = await checkAccountHealth(account({ refreshTokenExpiresAt: inDays(300) }));
    expect(r.tokenHealthStatus).toBe('healthy');
  });

  it('warns inside the window, though the access token has 60 days left', async () => {
    // THE BUG: this said `healthy`, because the only date it read was
    // `expiresAt` — which every refresh pushes another 60 days out.
    const r = await checkAccountHealth(account({ refreshTokenExpiresAt: inDays(20) }));
    expect(r.tokenHealthStatus).toBe('expiring_soon');
  });

  it('needs reconnection past the wall, however healthy the access token looks', async () => {
    const r = await checkAccountHealth(account({ refreshTokenExpiresAt: inDays(-1) }));
    expect(r.tokenHealthStatus).toBe('needs_reconnection');
    expect(r.isHealthy).toBe(false);
  });

  it('ignores a ceiling on a platform that has none', async () => {
    // A stray field must not start condemning X, whose refresh token really
    // does not expire.
    const r = await checkAccountHealth(
      account({ platform: 'x', refreshTokenExpiresAt: inDays(-1), lastSyncAt: new Date() }),
    );
    expect(r.tokenHealthStatus).not.toBe('needs_reconnection');
  });

  it('leaves an account with no ceiling recorded alone', async () => {
    // Every LinkedIn and Pinterest account connected before this shipped has no
    // `refreshTokenExpiresAt`. They must keep behaving exactly as before rather
    // than being condemned by a missing field.
    const r = await checkAccountHealth(account());
    expect(r.tokenHealthStatus).toBe('healthy');
  });

  it('only ever makes the verdict worse', async () => {
    // The ceiling is one input among several. An account already expired for
    // its own reasons must not be promoted to `expiring_soon` by a distant wall.
    const r = await checkAccountHealth(
      account({ expiresAt: inDays(-5), refreshTokenExpiresAt: inDays(300) }),
    );
    expect(r.tokenHealthStatus).toBe('expired');
  });
});
