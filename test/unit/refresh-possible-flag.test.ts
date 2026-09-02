import fs from 'fs';
import path from 'path';

/**
 * `refresh_possible` must mean what it says on every emit site.
 *
 * `social_account_token_expiring` is emitted from three places in the
 * health-check, and the property answers one question: can WE still fix this,
 * or is the user the only remedy? The three sites are not interchangeable —
 * one fires after a refresh SUCCEEDED and only a hard platform deadline is
 * approaching, the other two fire when the user has to reconnect by hand.
 *
 * The failure path carried `true` from the day it shipped until 2026-09-02,
 * directly contradicting the comment sitting on the same line: an Instagram
 * account months past expiry read `health: expired`, `refresh_possible: true`,
 * the exact case that comment names. Nothing read the property yet, so
 * no user was told the wrong thing — which is precisely why it survived. A
 * property nothing consumes has no symptom, and the first consumer inherits the
 * bug.
 *
 * Asserted on the source rather than by invoking the route because the route is
 * a Next handler over Firestore, four platform SDKs and PostHog; the thing worth
 * pinning is which literal sits at which branch, and that is legible directly.
 */

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/app/api/cron/health-check/route.ts'),
  'utf8'
);

/** Strip comments so a value named in prose is never mistaken for a real one. */
const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');

const CODE = stripComments(SOURCE);

/**
 * The `refresh_possible` literal from each emit site, in source order.
 *
 * Split on the event constant, drop the preamble before the first one, then read
 * the first `refresh_possible:` inside each resulting payload.
 */
const emitSites = (): boolean[] =>
  CODE.split('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING')
    .slice(1)
    .map((chunk) => chunk.match(/refresh_possible:\s*(true|false)/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => m[1] === 'true');

describe('social_account_token_expiring carries an honest refresh_possible', () => {
  it('still emits from exactly three sites', () => {
    // If this changes, the expectations below are describing code that moved.
    // Re-derive which branch each new site sits on rather than editing the count.
    expect(emitSites()).toHaveLength(3);
  });

  it('is true exactly once — the refresh-succeeded, deadline-approaching path', () => {
    // The one legitimate `true`: the token was renewed and the warning is about
    // a ceiling we cannot refresh past (LinkedIn's 365 days, TikTok's, Pinterest's).
    expect(emitSites().filter(Boolean)).toHaveLength(1);
  });

  it('is false on both user-must-reconnect paths', () => {
    // Site 2: a refresh was attempted and the platform refused it.
    // Site 3: no refresh was possible at all.
    // Both mean the same thing to the reader — only you can fix this.
    expect(emitSites().slice(1)).toEqual([false, false]);
  });

  it('pairs the only true with the deadline countdown, not with expiresAt', () => {
    // `days_left` on that site is the DEADLINE's countdown, not `daysLeft` from
    // `expiresAt` — they diverge on LinkedIn and Pinterest, where `expiresAt`
    // tracks a 60-day access token and is 60 days out on the day the year ends.
    const first = CODE.split('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING')[1] ?? '';
    expect(first).toMatch(/days_left:\s*deadlineDays/);
    expect(first).toMatch(/refresh_possible:\s*true/);
  });

  it('keeps the failure path next to the reconnect flag it already counted', () => {
    // The branch increments `flaggedForReconnect` and then says reconnecting is
    // impossible-to-avoid; emitting `refresh_possible: true` alongside that was
    // self-contradictory within a five-line window.
    const second = CODE.split('EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING')[2] ?? '';
    expect(second).toMatch(/refresh_possible:\s*false/);
  });
});
