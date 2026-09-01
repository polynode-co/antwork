/**
 * The warning that fires while a refresh still succeeds must key off a real
 * deadline, not off a status derived from it.
 *
 * Shipped 2026-08-31 keyed on `tokenHealthStatus === 'expiring_soon'` after a
 * successful refresh, reasoning that a refresh which worked and did not help
 * must mean a deadline it cannot move. On the first night it ran, 2026-09-01,
 * it emailed a real user: "Your YouTube connection expires in 365 days."
 *
 * Nonsense twice over. `refreshYouTubeToken` persists `expiresAt` a year out —
 * the refresh token never expires — but assigns the ~1-hour ACCESS token life
 * to the same field on the in-memory account it hands back, and the cron
 * revalidates that in-memory object. So the status came from the post-refresh
 * 1 hour (inside the 30-day window, forever) while the number came from the
 * pre-refresh year. X writes the identical divergence.
 *
 * Both halves are fixed here. These tests cover the half that must hold even if
 * some future platform reintroduces the other.
 */

import fs from 'fs';
import path from 'path';
import { refreshTokenDeadline } from '@/lib/socials/refresh-token-ceiling';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);

describe('which accounts have a deadline a refresh cannot move', () => {
  it.each(['youtube', 'x'])('%s has none, so it can never raise this warning', (platform) => {
    // THE BUG. Both store a fake far-future `expiresAt` and track validity via
    // `lastSyncAt`; neither has a wall behind it at all.
    expect(refreshTokenDeadline({ platform, expiresAt: inDays(365) })).toBeNull();
    // Even handed the 1-hour value that fooled the old check.
    expect(refreshTokenDeadline({ platform, expiresAt: new Date(Date.now() + 3600_000) })).toBeNull();
  });

  it.each(['instagram', 'threads', 'facebook'])('%s has none either', (platform) => {
    expect(refreshTokenDeadline({ platform, expiresAt: inDays(3) })).toBeNull();
  });

  it('tiktok uses expiresAt, which already IS its refresh-token life', () => {
    const deadline = inDays(20);
    expect(refreshTokenDeadline({ platform: 'tiktok', expiresAt: deadline })).toEqual(deadline);
  });

  it.each(['linkedin', 'pinterest'])('%s uses the recorded ceiling', (platform) => {
    const ceiling = inDays(12);
    // Explicitly NOT expiresAt, which is the 60-day access token and would say
    // there are two months left on the day the year runs out.
    expect(
      refreshTokenDeadline({ platform, expiresAt: inDays(60), refreshTokenExpiresAt: ceiling }),
    ).toEqual(ceiling);
  });

  it('an account with no ceiling recorded yet has no deadline', () => {
    // Everything connected before the ceiling shipped. It must stay silent
    // rather than warn on a date it does not know.
    expect(refreshTokenDeadline({ platform: 'linkedin', expiresAt: inDays(60) })).toBeNull();
  });

  it('accepts a Firestore Timestamp as well as a Date', () => {
    const d = inDays(5);
    expect(
      refreshTokenDeadline({ platform: 'tiktok', expiresAt: { toDate: () => d } }),
    ).toEqual(d);
  });
});

describe('the cron asks for the deadline instead of reading a status', () => {
  const CRON = fs.readFileSync(
    path.join(process.cwd(), 'src/app/api/cron/health-check/route.ts'),
    'utf8',
  );
  const CODE = CRON.replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');

  it('no longer gates the quiet warning on expiring_soon', () => {
    expect(CODE).not.toContain("revalidation.tokenHealthStatus === 'expiring_soon'");
    expect(CODE).toContain('refreshTokenDeadline(account)');
  });

  it('reports the deadline countdown, not the access token countdown', () => {
    // Emailing `daysLeft` here is what produced "expires in 365 days".
    const branch = CODE.slice(CODE.indexOf('refreshTokenDeadline(account)'));
    const emit = branch.slice(0, branch.indexOf('});'));
    expect(emit).toContain('days_left: deadlineDays');
    expect(emit).not.toContain('days_left: daysLeft');
  });
});

describe('a refresh no longer contradicts what it just persisted', () => {
  it.each(['youtube', 'x'])('%s mirrors the stored expiry onto the account', (platform) => {
    const source = fs
      .readFileSync(path.join(process.cwd(), `src/lib/platforms/${platform}/token.ts`), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('//'))
      .join('\n');

    // Recomputing from `tokenData.expires_in` is the divergence: Firestore gets
    // a year, the returned object gets an hour, and whoever revalidates the
    // object sees an account that is always about to expire.
    expect([platform, source.includes('account.expiresAt = expiresAt;')]).toEqual([
      platform,
      false,
    ]);
    expect([platform, source.includes('updateData.expiresAt')]).toEqual([platform, true]);
  });
});
