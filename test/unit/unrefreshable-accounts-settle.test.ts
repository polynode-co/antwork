/**
 * An account only the user can fix must say so, and then go quiet.
 *
 * `attemptRefresh` returns at the `unsupported` and `no_refresh_token` guards
 * BEFORE the try/catch that writes `tokenHealthStatus`. So the one pair of
 * paths that knows for certain a refresh is impossible were the only ones that
 * never recorded it. LinkedIn and TikTok accounts sat at `expired`, which reads as "might
 * come back", while the nightly job retried them at a guaranteed instant failure, every
 * night, forever.
 *
 * Two halves that only work together: mark the state, then skip on it. Marking
 * without skipping still retries; skipping without marking never engages,
 * because nothing would ever set the state.
 */

import fs from 'fs';
import path from 'path';

const SOURCE = fs
  .readFileSync(path.join(process.cwd(), 'src/lib/services/token-refresh-service.ts'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('//'))
  .join('\n');

describe('the state gets recorded', () => {
  it.each(["outcome: 'unsupported'", "outcome: 'no_refresh_token'"])(
    'marks the account before returning %s',
    (outcome) => {
      // The guard returns early; without this the status is never written and
      // the skip below can never engage.
      const upTo = SOURCE.slice(0, SOURCE.indexOf(outcome));
      const nearby = upTo.slice(-260);
      expect([outcome, nearby.includes('await markUnrefreshable(account, error)')]).toEqual([
        outcome,
        true,
      ]);
    },
  );

  it('writes needs_reconnection, the state that means only you can fix this', () => {
    expect(SOURCE).toContain("tokenHealthStatus: 'needs_reconnection'");
  });

  it('does not rewrite an account already in that state', () => {
    // A no-op write every night is the same nightly noise in a different table.
    const fn = SOURCE.slice(SOURCE.indexOf('async function markUnrefreshable'));
    const head = fn.slice(0, fn.indexOf('try {'));
    expect(head).toContain("account.tokenHealthStatus === 'needs_reconnection'");
    expect(head).toContain('return;');
  });

  it('cannot turn one bad account into a failed run', () => {
    // This is inside the per-account loop. An unhandled write failure here
    // would abort the run for everyone after it — the exact shape of the
    // `needsTokenRefresh` throw that this loop already guards against.
    const fn = SOURCE.slice(SOURCE.indexOf('async function markUnrefreshable'));
    expect(fn.slice(0, fn.indexOf('\n}'))).toContain('catch');
  });
});

describe('the settled account then goes quiet', () => {
  it('the refresh loop skips needs_reconnection, as the health-check cron does', () => {
    const loop = SOURCE.slice(SOURCE.indexOf('for (const account of accounts)'));
    const head = loop.slice(0, loop.indexOf('// Attempt to refresh'));
    expect(head).toContain("account.tokenHealthStatus === 'needs_reconnection'");
    expect(head).toContain('skipped++');
  });

  it('skips rather than counting it as an attempt', () => {
    // Counting it as attempted-and-failed would keep it in the failure rate
    // forever, which is the metric an alert would be built on.
    const loop = SOURCE.slice(SOURCE.indexOf('for (const account of accounts)'));
    const guard = loop.slice(
      loop.indexOf("account.tokenHealthStatus === 'needs_reconnection'"),
    );
    const body = guard.slice(0, guard.indexOf('}'));
    expect(body).toContain('skipped++');
    expect(body).not.toContain('failed++');
  });
});
