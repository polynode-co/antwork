/**
 * A `social_accounts` document as the browser may see it: no credentials.
 *
 * The documents hold every platform's OAuth tokens, and Firestore rules cannot
 * hide fields, so the browser no longer reads the collection at all. Any key
 * ending in Token, Jwt, Secret or Password is dropped (`accessToken`,
 * `refreshToken`, `mainAccessToken`, Bluesky's `accessJwt`/`refreshJwt`).
 * Telegram channels hold no credential at all: they publish through Antwork's
 * bot, whose token is the server's `TELEGRAM_BOT_TOKEN` and never stored here.
 * `tokenHealthStatus` and `refreshTokenExpiresAt` end otherwise and stay.
 * Timestamps become ISO strings, which `toBrowserAccount` turns back into Dates.
 */

const SECRET_KEY = /(token|jwt|secret|password)$/i;

function plain(value: unknown): unknown {
  if (value && typeof value === 'object') {
    const v = value as { toDate?: () => Date };
    if (typeof v.toDate === 'function') return v.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(plain);
    return Object.fromEntries(Object.entries(value).map(([k, inner]) => [k, plain(inner)]));
  }
  return value;
}

export function publicSocialAccount(id: string, data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { id };
  for (const [key, value] of Object.entries(data)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = plain(value);
  }
  // The one thing the UI asked a token for: whether "Refresh" can work.
  out.hasRefreshToken = typeof data.refreshToken === 'string' && data.refreshToken.length > 0;
  return out;
}
