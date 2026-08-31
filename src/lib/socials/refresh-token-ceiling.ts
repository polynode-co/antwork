/**
 * The date a platform stops letting us refresh at all, no matter what we do.
 *
 * Distinct from `expiresAt`, which is the ACCESS token and moves forward on
 * every refresh. This is the refresh token's own life, and refreshing does not
 * extend it — after it, only the user re-authorising produces a working
 * connection.
 *
 * Modelling it matters because otherwise the account reads `healthy` right up
 * to the moment it dies. LinkedIn and Pinterest both roll `expiresAt` forward
 * every ~60 days, so nothing in the system knew a one-year wall existed:
 * `checkAccountHealth` saw two months of runway, reported healthy, and the
 * first anyone heard of it was a refresh failing and a post not going out. That
 * is the exact shape of failure the token-expiring warning was built to
 * prevent.
 *
 * TikTok is deliberately absent. It already encodes its 1-year refresh-token
 * life directly in `expiresAt` — `refreshTikTokToken` pointedly does not touch
 * that field — so it is already modelled and adding a second source would give
 * two dates to disagree.
 *
 * Facebook is absent because it has no refresh at all, X and YouTube because
 * their refresh tokens genuinely do not expire, and Instagram and Threads
 * because their access token IS the refresh credential, so `expiresAt` already
 * is the ceiling.
 */
const CEILING_DAYS: Readonly<Record<string, number>> = {
  // https://learn.microsoft.com/en-us/linkedin/shared/authentication/programmatic-refresh-tokens
  linkedin: 365,
  // Pinterest refresh tokens expire at one year and are not extended by use.
  pinterest: 365,
};

/** Platforms whose refresh token has a life of its own. */
export function hasRefreshTokenCeiling(platform: string): boolean {
  return platform in CEILING_DAYS;
}

/**
 * When this platform's refresh token dies, counted from authorisation.
 *
 * Call at the OAuth callback and store the result. Never recompute it on
 * refresh: the whole point is that the wall does not move, and rewriting it
 * from "now" on every refresh would push it forward forever and model nothing.
 */
export function refreshTokenCeilingFrom(platform: string, from: Date = new Date()): Date | null {
  const days = CEILING_DAYS[platform];
  return days === undefined ? null : new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}
