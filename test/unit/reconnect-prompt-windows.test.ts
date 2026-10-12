/**
 * "Reconnect" must mean the user really has to act.
 *
 * The `expiring_soon` badge opened 30 days before the access token's expiry,
 * while the nightly refresher only renews from 7 days out. On LinkedIn that was
 * a Reconnect prompt for days 30 to 53 of every 60-day token, and on Pinterest
 * (about 30-day access tokens) a permanent one. On 2026-10-12 a user
 * reconnected two healthy LinkedIn accounts because of it.
 *
 * The API probe is stubbed to succeed throughout: these are accounts whose
 * credentials work.
 */

import type { SocialAccount } from '@/types/database';

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toDate: () => new Date() }) } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) })),
}));

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);

function account(platform: string, overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'acc1',
    platform,
    accountName: 'Acme',
    accessToken: 'token',
    refreshToken: 'refresh',
    expiresAt: inDays(60),
    lastSyncAt: new Date(),
    ...overrides,
  } as SocialAccount;
}

describe('the expiring_soon badge waits for the refresher', () => {
  let checkAccountHealth: (a: SocialAccount) => Promise<{ tokenHealthStatus: string; isHealthy: boolean }>;

  beforeEach(async () => {
    jest.resetModules();
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: {} }),
      text: async () => '{}',
    })) as unknown as typeof fetch;
    ({ checkAccountHealth } = await import('@/lib/services/connection-health-service'));
  });

  it.each(['linkedin', 'pinterest', 'instagram', 'threads'])(
    '%s with 11 days left is healthy: the refresher renews it from 7 days out',
    async (platform) => {
      const r = await checkAccountHealth(account(platform, { expiresAt: inDays(11) }));
      expect(r.tokenHealthStatus).toBe('healthy');
    },
  );

  it.each(['linkedin', 'pinterest', 'instagram', 'threads'])(
    '%s inside the last 2 days is expiring_soon: five nightly refreshes have failed',
    async (platform) => {
      const r = await checkAccountHealth(account(platform, { expiresAt: inDays(1.5) }));
      expect(r.tokenHealthStatus).toBe('expiring_soon');
    },
  );

  it('keeps the 30-day warning for TikTok, whose expiresAt is the immovable refresh-token life', async () => {
    const r = await checkAccountHealth(account('tiktok', { expiresAt: inDays(20) }));
    expect(r.tokenHealthStatus).toBe('expiring_soon');
  });

  it("keeps the 30-day warning for LinkedIn's one-year refresh-token deadline", async () => {
    const r = await checkAccountHealth(
      account('linkedin', { expiresAt: inDays(50), refreshTokenExpiresAt: inDays(20) }),
    );
    expect(r.tokenHealthStatus).toBe('expiring_soon');
  });

  it('does not condemn a working Facebook page when its one-year tracking date passes', async () => {
    const r = await checkAccountHealth(account('facebook', { expiresAt: inDays(-1), refreshToken: undefined }));
    expect(r.tokenHealthStatus).toBe('healthy');
    expect(r.isHealthy).toBe(true);
  });
});

describe('connectionExpiry', () => {
  it('counts down to the refresh-token deadline when it comes before the access token', async () => {
    const { connectionExpiry } = await import('@/lib/socials/account-attention');
    const deadline = inDays(10);
    const a = account('linkedin', { expiresAt: inDays(50), refreshTokenExpiresAt: deadline });
    expect(connectionExpiry(a)?.getTime()).toBe(deadline.getTime());
  });

  it('uses the access token when there is no deadline', async () => {
    const { connectionExpiry } = await import('@/lib/socials/account-attention');
    const access = inDays(5);
    expect(connectionExpiry(account('instagram', { expiresAt: access }))?.getTime()).toBe(access.getTime());
  });

  it('reads serialised dates, which is how Home receives them', async () => {
    const { connectionExpiry } = await import('@/lib/socials/account-attention');
    const access = inDays(5);
    const a = account('linkedin', { expiresAt: access.toISOString() as unknown as Date });
    expect(connectionExpiry(a)?.getTime()).toBe(access.getTime());
  });
});
