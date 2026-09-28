import fs from 'fs';
import path from 'path';
import {
  MAX_WARNING_SWEEPS,
  deadConnectionFacts,
  shouldWarnAboutDeadConnection,
  isTerminallyQuiet,
} from '@/lib/socials/reconnect-warning';

/**
 * A warning about a dead connection has to end.
 *
 * The health-check cron had no memory of having warned, so it re-emitted
 * `social_account_token_expiring` for the same account every night forever,
 * even for a token dead for months. PostHog's 45-day person-and-platform mask
 * limits the emails, but a mask is a rate limit, not a stop: it expires and
 * re-arms, so the owner would be told their Instagram "has expired" every 45
 * days indefinitely.
 */

describe('the reconnect warning stops', () => {
  it('warns on the first unrecoverable sweep', () => {
    // The whole point is that the warning still lands. Going quiet is the
    // second-order fix; failing to warn at all would be the original bug this
    // event was built to solve.
    expect(shouldWarnAboutDeadConnection(1)).toBe(true);
  });

  it('warns through the last sweep of the window and not past it', () => {
    expect(shouldWarnAboutDeadConnection(MAX_WARNING_SWEEPS)).toBe(true);
    expect(shouldWarnAboutDeadConnection(MAX_WARNING_SWEEPS + 1)).toBe(false);
  });

  it('stays quiet however long the connection stays dead', () => {
    // 155 sweeps happened for real: an
    // Instagram connection 155 days past expiry and still emitting nightly.
    expect(shouldWarnAboutDeadConnection(155)).toBe(false);
    expect(isTerminallyQuiet(155)).toBe(true);
  });

  it('treats a document written before the field existed as never warned', () => {
    // Every social_accounts doc in prd predates this field, so `undefined` is
    // the state the first run after deploy actually sees. It must mean "no dead
    // sweeps yet", not "already quiet" — otherwise the fix ships by silencing
    // every genuine warning as well.
    expect(isTerminallyQuiet(undefined)).toBe(false);
    expect(isTerminallyQuiet(0)).toBe(false);
  });

  it('fits inside the PostHog mask, so the run of warnings is one email', () => {
    // The `Social connection expiring` workflow masks per {person}-{platform}
    // for 45 days. A window longer than that would send a second email for the
    // same dead connection, which is the behaviour being removed.
    const POSTHOG_MASK_DAYS = 45;
    expect(MAX_WARNING_SWEEPS).toBeLessThan(POSTHOG_MASK_DAYS);
  });
});

/**
 * Asserted on the source for the same reason `refresh-possible-flag.test.ts`
 * is: the route is a Next handler over Firestore, four platform SDKs and
 * PostHog, and the thing worth pinning is which branch got the guard.
 */
const ROUTE = fs.readFileSync(
  path.join(process.cwd(), 'src/app/api/cron/health-check/route.ts'),
  'utf8'
);

const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');

const CODE = stripComments(ROUTE);

describe('the health-check cron gates both user-must-reconnect emits', () => {
  it('guards the two terminal emits and leaves the refresh-succeeded one alone', () => {
    // Site 1 fires after a refresh WORKED, warning about a ceiling no refresh
    // can move (LinkedIn's 365 days, TikTok's, Pinterest's). It is already
    // bounded: once past the wall the refresh fails and the account routes to
    // site 3 instead, so it needs no counter and must not get one — a ceiling
    // warning is honest, recurring and has `days_left` above zero.
    const chunks = CODE.split('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING');
    expect(chunks).toHaveLength(4); // preamble + 3 emit sites

    // The call that opens emit site N is at the END of chunk N-1: each chunk
    // stops mid-call at `...captureServer(account.ownerId, `, because the split
    // token is the event constant that comes next.
    const guarded = (n: number) =>
      /if \(warn\) await captureServer\(account\.ownerId,\s*$/.test(chunks[n - 1]);
    expect(guarded(1)).toBe(false);
    expect(guarded(2)).toBe(true);
    expect(guarded(3)).toBe(true);
  });

  it('counts a sweep on exactly the two branches that go quiet', () => {
    expect(CODE.match(/recordUnrecoverableSweep\(account\.id/g)).toHaveLength(2);
  });

  it('clears the count when a refresh brings the connection back', () => {
    // Without this an account that died, was reconnected and died again would
    // inherit its old count and go quiet early — or immediately.
    expect(CODE).toMatch(/clearUnrecoverableSweeps\(account\.id/);
  });

  it('never deactivates the account to silence it', () => {
    // `isActive: false` is the flag that looks like "stop sweeping this" and is
    // not: the Socials page filters on it and holds the only Reconnect button,
    // so deactivating a dead connection strands the user with no way back.
    // `token-refresh-service` and `platforms/instagram/token` both say so on
    // their own failure paths, the second because it once did exactly that.
    expect(CODE).not.toMatch(/isActive:\s*false/);
  });
});

describe('deadConnectionFacts', () => {
  // 2026-09-28: a 2.5-day-old Pinterest account whose grant Pinterest had
  // revoked was emailed "expires in 28 days". The workflow branches on
  // `days_left > 0`, so a rejected token must never carry a positive count.
  it('reports a rejected token as already dead', () => {
    expect(deadConnectionFacts(28, 'expiring_soon', true)).toEqual({
      days_left: 0,
      health: 'needs_reconnection',
    })
  })

  it('keeps a negative count for a token that died long ago', () => {
    expect(deadConnectionFacts(-162, 'expired', true)).toEqual({
      days_left: -162,
      health: 'needs_reconnection',
    })
  })

  it('treats an unknown expiry on a rejected token as dead', () => {
    expect(deadConnectionFacts(null, 'needs_reconnection', true).days_left).toBe(0)
  })

  it('leaves a still-valid token that cannot be renewed with its real countdown', () => {
    expect(deadConnectionFacts(7, 'expiring_soon', false)).toEqual({
      days_left: 7,
      health: 'expiring_soon',
    })
  })
})
