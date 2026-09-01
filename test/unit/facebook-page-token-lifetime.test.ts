/**
 * A Facebook page token must be derived from the LONG-LIVED user token.
 *
 * Facebook mints a page access token with the lifetime of whatever user token
 * asked for it. `/me/accounts` ran on the short-lived token — before the
 * `fb_exchange_token` call that turns ~1 hour into 60 days — so every page
 * token stored was a one-hour token.
 *
 * It was stored against `expiresAt`, which is computed from the long-lived USER
 * token and therefore said sixty days. Facebook is the one platform with no
 * refresh path at all (`token-refresh-service` has no branch for it), so
 * nothing re-derived the page token and nothing contradicted the expiry: the
 * connection read healthy in the UI and in `checkAccountHealth` for two months,
 * having stopped working within the hour.
 *
 * This is an ordering property, which is why it is asserted against the source.
 * The failure is invisible at runtime for an hour and then indistinguishable
 * from a revoked connection.
 */

import fs from 'fs';
import path from 'path';

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/app/api/socials/facebook/callback/route.ts'),
  'utf8',
);

/**
 * Source with comments removed, so prose about the bug cannot satisfy a test.
 *
 * Whole comment lines only. A `/\/\/.*$/` sweep also eats the `//` inside every
 * `https://` URL, which is precisely what these assertions look for.
 */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('//'))
  .join('\n');

describe('the page token outlives the hour', () => {
  it('exchanges for the long-lived token before asking for pages', () => {
    const exchange = CODE.indexOf('fb_exchange_token');
    const pages = CODE.indexOf('me/accounts');

    expect(exchange).toBeGreaterThan(-1);
    expect(pages).toBeGreaterThan(-1);
    expect(exchange).toBeLessThan(pages);
  });

  it('asks for pages with the long-lived token, not the short-lived one', () => {
    // THE BUG: `access_token=${access_token}` on this call.
    const url = CODE.split('\n').find((l) => l.includes('me/accounts?'));

    expect(url).toBeDefined();
    expect(url).toContain('${longLivedToken}');
    expect(url).not.toContain('${access_token}');
  });

  it('stamps expiresAt from the page token life, never from the raw user token', () => {
    // The two have to agree, and the thing they must agree ON is the PAGE
    // token, which is what publishing uses. `longLivedExpiresIn` is the user
    // token's sixty days and is only correct when the exchange failed, where it
    // is reached through `pageTokenLifeSeconds`.
    expect(CODE).toContain('pageTokenLifeSeconds');
    expect(CODE).not.toContain('new Date(Date.now() + longLivedExpiresIn * 1000)');
  });

  it('does not fall back to a 60-day expiry it has not earned', () => {
    // If Facebook omits `expires_in` and the exchange then fails, a 60-day
    // default records a token that dies this afternoon as healthy for two
    // months. The fallback must stay one hour.
    expect(CODE).toContain('const SHORT_LIVED_FALLBACK_SECONDS = 60 * 60;');
    expect(CODE).toContain('expires_in || SHORT_LIVED_FALLBACK_SECONDS');
  });
});

describe('the stored expiry is the page token\'s, not the user token\'s', () => {
  it('records a tracking year once the exchange succeeds', () => {
    // A page token derived from a LONG-LIVED user token does not expire. Storing
    // the user token's sixty days against it made `checkAccountHealth` mark the
    // connection `expired` on day 60, and `tokenCanPublish` refuses `expired` —
    // so we forced an annual-platform-style reconnection every two months on a
    // credential that still worked. Facebook was only a 60-day platform because
    // of this line.
    expect(CODE).toContain('const PAGE_TOKEN_TRACKING_SECONDS = 365 * 24 * 60 * 60;');
    expect(CODE).toContain('exchangedForLongLived');
  });

  it('keeps the short life when the exchange did NOT succeed', () => {
    // The dangerous half. A failed exchange leaves a short-lived user token,
    // whose page tokens die within the hour; claiming a year there would be the
    // original bug in reverse and twelve times worse. The year must be reachable
    // only through the success flag.
    const pick = CODE.slice(CODE.indexOf('const pageTokenLifeSeconds'));
    const expr = pick.slice(0, pick.indexOf(';'));
    expect(expr).toContain('exchangedForLongLived');
    expect(expr).toContain('PAGE_TOKEN_TRACKING_SECONDS');
    expect(expr).toContain('longLivedExpiresIn');
  });

  it('only sets the flag inside the successful-exchange branch', () => {
    // If it were set unconditionally, every failed exchange would record a year
    // against a one-hour token and nothing would ever flag the account.
    const before = CODE.slice(0, CODE.indexOf('exchangedForLongLived = true;'));
    expect(before).toContain('fb_exchange_token');
    expect(before).toContain('longLivedTokenData.access_token');
  });
});
