/**
 * A working access token cannot outlive the refresh token behind it.
 *
 * LinkedIn and Pinterest both store `expiresAt` from the platform's
 * `expires_in` — the ~60-day ACCESS token — and every refresh rolls it forward.
 * Stored accounts bear this out: a LinkedIn account's `expiresAt` sits exactly sixty days
 * after its connection, and a Pinterest account's the same.
 *
 * So nothing in the system knew a one-year wall existed. `checkAccountHealth`
 * saw two months of runway and answered `healthy` on the day before the refresh
 * token died. Then the refresh fails, the account flips to
 * `needs_reconnection`, and the first the owner hears of it is a post that did
 * not go out — the exact failure the token-expiring warning was built to
 * prevent for Instagram.
 *
 * TikTok is deliberately NOT in the ceiling map: it already encodes its 1-year
 * refresh-token life in `expiresAt` and `refreshTikTokToken` pointedly leaves
 * that field alone, so a second source would only give two dates to disagree.
 */

import fs from 'fs';
import path from 'path';
import {
  hasRefreshTokenCeiling,
  refreshTokenCeilingFrom,
} from '@/lib/socials/refresh-token-ceiling';

const days = (n: number) => n * 24 * 60 * 60 * 1000;

describe('which platforms have a wall', () => {
  it.each(['linkedin', 'pinterest'])('%s does', (platform) => {
    expect(hasRefreshTokenCeiling(platform)).toBe(true);
  });

  it.each([
    ['tiktok', 'already models the year in expiresAt'],
    ['x', 'refresh token does not expire'],
    ['youtube', 'refresh token does not expire; consent screen is published'],
    ['instagram', 'the access token IS the refresh credential'],
    ['threads', 'the access token IS the refresh credential'],
    ['facebook', 'no refresh at all'],
  ])('%s does not, because it %s', (platform) => {
    expect(hasRefreshTokenCeiling(platform)).toBe(false);
    expect(refreshTokenCeilingFrom(platform)).toBeNull();
  });

  it('counts a year from authorisation', () => {
    const from = new Date('2026-08-31T00:00:00Z');
    expect(refreshTokenCeilingFrom('linkedin', from)?.toISOString()).toBe(
      new Date(from.getTime() + days(365)).toISOString(),
    );
  });
});

describe('the wall is written once and never moved', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

  it.each(['linkedin', 'pinterest'])('%s stores it at the OAuth callback', (platform) => {
    const source = read(`src/app/api/socials/${platform}/callback/route.ts`);
    expect([platform, source.includes('refreshTokenExpiresAt')]).toEqual([platform, true]);
    expect([platform, source.includes('refreshTokenCeilingFrom')]).toEqual([platform, true]);
  });

  it.each(['linkedin', 'pinterest', 'tiktok'])(
    '%s refresh never rewrites it',
    (platform) => {
      // Recomputing the ceiling from "now" on every refresh would push it
      // forward forever and model nothing at all. This is the single property
      // the whole idea rests on.
      const source = read(`src/lib/platforms/${platform}/token.ts`);
      expect([platform, source.includes('refreshTokenExpiresAt')]).toEqual([platform, false]);
    },
  );
});
