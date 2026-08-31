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

  it('still stamps expiresAt from the long-lived lifetime', () => {
    // The two have to agree. Fixing the ordering without this would leave the
    // opposite skew — a 60-day page token recorded as expiring in an hour.
    expect(CODE).toContain('new Date(Date.now() + longLivedExpiresIn * 1000)');
  });

  it('does not fall back to a 60-day expiry it has not earned', () => {
    // If Facebook omits `expires_in` and the exchange then fails, a 60-day
    // default records a token that dies this afternoon as healthy for two
    // months. The fallback must stay one hour.
    expect(CODE).toContain('const SHORT_LIVED_FALLBACK_SECONDS = 60 * 60;');
    expect(CODE).toContain('expires_in || SHORT_LIVED_FALLBACK_SECONDS');
  });
});
