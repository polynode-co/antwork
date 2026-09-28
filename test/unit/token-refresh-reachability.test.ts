/**
 * The refresh has to be able to run, and a failure must not destroy the account.
 *
 * `refreshInstagramToken` was registered in `REFRESH_FUNCTIONS`, correctly
 * selected by `isInstagramTokenExpired`, and never once called. `refreshAccountToken`
 * returned early on `!account.refreshToken` — a field Instagram's OAuth flow does
 * not issue and its callback correctly never writes, because for Instagram and
 * Threads the ACCESS token is the refresh credential.
 *
 * Nothing failed. The nightly cron counted it under `tokens_failed` and moved on,
 * and that counter is deliberately excluded from the alerting metric names. So the
 * job reported a completed run every night while Instagram tokens ran out their
 * 60 days and died permanently: an Instagram account could sit months past
 * expiry, not recoverable without the user reconnecting.
 *
 * Threads had the identical bug and survived on luck: the 6-hourly metrics job
 * calls its refresh directly. That job skips posts older than 30 days, which is
 * why Instagram got no such reprieve.
 *
 * These tests are about REACHABILITY and RECOVERABILITY, not about whether a
 * refresh succeeds — that needs the platform.
 */

import fs from 'fs';
import path from 'path';
import { PLATFORMS_NEEDING_REFRESH_TOKEN } from '@/lib/services/token-refresh-service';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

const SERVICE = read('src/lib/services/token-refresh-service.ts');
const HEALTH_CRON = read('src/app/api/cron/health-check/route.ts');
const HEALTH_SERVICE = read('src/lib/services/connection-health-service.ts');

/** The two whose access token is its own refresh credential. */
const SELF_REFRESHING = ['instagram', 'threads'];

describe('the refresh can actually be reached', () => {
  it.each(SELF_REFRESHING)('%s is not required to have a stored refreshToken', (platform) => {
    // THE BUG, stated as the rule it broke. These platforms refresh with
    // `ig_refresh_token` / `th_refresh_token`, which take the current access
    // token — there is no separate refresh token to store.
    expect(PLATFORMS_NEEDING_REFRESH_TOKEN.has(platform)).toBe(false);
  });

  it.each(['linkedin', 'x', 'youtube', 'tiktok', 'pinterest'])(
    '%s still is, because it uses a real refresh grant',
    (platform) => {
      expect(PLATFORMS_NEEDING_REFRESH_TOKEN.has(platform)).toBe(true);
    },
  );

  it('the guard asks the platform, not the row', () => {
    // A bare `if (!account.refreshToken)` is the bug returning.
    const body = SERVICE.slice(
      SERVICE.indexOf('export async function refreshAccountToken'),
      SERVICE.indexOf('try {', SERVICE.indexOf('export async function refreshAccountToken')),
    ).replace(/\/\/.*$/gm, '');
    expect(body).toContain('PLATFORMS_NEEDING_REFRESH_TOKEN');
  });

  it('the health-check cron uses the same rule rather than a stricter one', () => {
    // It had an independently written copy of the same guard, so there was no
    // fallback when the nightly job skipped these platforms.
    const gate = HEALTH_CRON.slice(
      HEALTH_CRON.indexOf('const canRefresh'),
      HEALTH_CRON.indexOf('if (canRefresh)'),
    ).replace(/\/\/.*$/gm, '');
    expect(gate).toContain('PLATFORMS_NEEDING_REFRESH_TOKEN');
  });

  it('no longer condemns instagram or threads on a single failed probe', () => {
    // `needs_reconnection` is a one-way latch — the health-check cron refuses to
    // refresh anything already in it — so one blip against graph.instagram.com
    // permanently killed an account whose token was valid and refreshable.
    const source = HEALTH_SERVICE.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(source).not.toMatch(
      /platform === 'threads'\s*\|\|\s*account\.platform === 'instagram'/,
    );
  });
});

describe('a failed refresh leaves something to recover', () => {
  it.each(['instagram', 'threads', 'pinterest'])(
    '%s flags the account instead of dismantling it',
    (platform) => {
      // `isActive: false` removes the doc from BOTH crons' `isActive == true`
      // queries and from the Socials page, which holds the only Reconnect
      // button. Deleting the token throws away a credential a later refresh
      // might still have used. `token-refresh-service` states this rule for its
      // own failure path; these three contradicted it.
      const source = read(`src/lib/platforms/${platform}/token.ts`).replace(/\/\/.*$/gm, '');
      expect([platform, source.includes('isActive: false')]).toEqual([platform, false]);
      expect([platform, source.includes("tokenHealthStatus: 'needs_reconnection'")]).toEqual([
        platform,
        true,
      ]);
    },
  );

  it('one malformed document does not abort the run for everyone after it', () => {
    // `needsTokenRefresh` throws when `expiresAt` is missing on a platform that
    // keys off it. The loop called it bare, so a single bad row silently ended
    // the run — while the cron still logged a completed one.
    const loop = SERVICE.slice(SERVICE.indexOf('for (const account of accounts)'));
    const head = loop.slice(0, loop.indexOf('// Attempt to refresh'));
    expect(head).toContain('try {');
    expect(head).toContain('needsTokenRefresh(account)');
    expect(head).toContain('continue;');
  });
});

/**
 * The warning has to exist before the thing it warns about.
 *
 * `social_account_token_expired` fires on refresh failure — at or after death,
 * and on Instagram death is permanent. An account could reach that state
 * before anyone noticed, because nothing told its owner while reconnecting was
 * still free.
 */
describe('an account only the user can fix produces a signal', () => {
  const CRON = read('src/app/api/cron/health-check/route.ts');

  it('emits on every branch that ends with the user, not just the loud ones', () => {
    // Three ways an account ends up needing its owner:
    //   1. refresh was impossible for this platform,
    //   2. refresh was attempted and failed,
    //   3. refresh SUCCEEDED and the account is still `expiring_soon`.
    //
    // The third is the quiet one and it covers every annual platform. TikTok
    // pins `expiresAt` to its 1-year refresh-token life on purpose; LinkedIn
    // and Pinterest carry `refreshTokenExpiresAt` for the same reason. For the
    // last 30 days of that year the access token refreshes perfectly every
    // night while the deadline it cannot move keeps approaching. Covering only
    // the first two means those users are told when the year runs out, not before.
    expect((CRON.match(/SOCIAL_ACCOUNT_TOKEN_EXPIRING/g) ?? []).length).toBe(3);
  });

  it('the quiet branch asks for a deadline instead of reading a status', () => {
    // It first read `revalidation.tokenHealthStatus === 'expiring_soon'`, on the
    // reasoning that a refresh which worked and did not help must mean a
    // deadline it cannot move. `refreshYouTubeToken` persists a year to
    // Firestore but hands back an in-memory account carrying the 1-hour access
    // token, so YouTube read `expiring_soon` on every run and a real user was
    // emailed "expires in 365 days". See quiet-warning-deadline.test.ts.
    const branch = CRON.slice(CRON.indexOf('A refresh that worked and cannot move'));
    const guard = branch.slice(0, branch.indexOf('captureServer'));
    expect(guard).toContain('refreshTokenDeadline(account)');
    expect(guard).not.toContain("tokenHealthStatus === 'expiring_soon'");
  });

  it('says whether reconnecting is the only remedy', () => {
    // `refresh_possible: false` is the Instagram-past-60-days case, where no
    // amount of retrying helps and the email is the entire fix.
    expect(CRON).toContain('refresh_possible: false');
    expect(CRON).toContain('refresh_possible: true');
  });

  it('carries the owner and the runway', () => {
    expect(CRON).toContain('account.ownerId');
    // The dead-connection sites route the runway through `deadConnectionFacts`,
    // which zeroes it once the platform has rejected the token.
    expect(CRON).toMatch(/deadConnectionFacts\(daysLeft,/);
  });

  it('no longer claims to notify users itself', () => {
    // The docblock said "Notify users about accounts that need reconnection"
    // while sending nothing, for long enough that the code below it grew a
    // comment pointing out the lie.
    const doc = CRON.slice(0, CRON.indexOf('export async function GET'));
    expect(doc).not.toContain('Notify users about accounts that need reconnection');
    expect(CRON).not.toContain('user not notified');
  });
});
