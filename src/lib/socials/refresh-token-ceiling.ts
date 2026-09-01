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

/**
 * The deadline a refresh cannot move, or null if there isn't one.
 *
 * This is what the health-check cron's warning must key off. It first keyed off
 * `tokenHealthStatus === 'expiring_soon'` after a successful refresh, on the
 * reasoning that a refresh which worked and did not help must mean an
 * immovable deadline. It does not.
 *
 * `refreshYouTubeToken` persists `expiresAt` a YEAR out (a refresh token that
 * never expires) but assigns the ~1-hour ACCESS token life to the same field on
 * the in-memory account it hands back. The cron revalidates that in-memory
 * object, so YouTube read `expiring_soon` on every run forever. On 2026-09-01
 * that emailed a real user "your YouTube connection expires in 365 days" —
 * nonsense twice over, since the number came from the pre-refresh value while
 * the status came from the post-refresh one. X writes the same divergence.
 *
 * Asking for the deadline directly cannot be fooled that way: X and YouTube
 * have none, so they can never produce this warning again regardless of what
 * any status says.
 */
export function refreshTokenDeadline(account: {
  platform: string;
  expiresAt?: Date | { toDate: () => Date };
  refreshTokenExpiresAt?: Date | { toDate: () => Date };
}): Date | null {
  const toDate = (v: Date | { toDate: () => Date } | undefined): Date | null =>
    v instanceof Date ? v : v ? v.toDate() : null;

  if (account.refreshTokenExpiresAt) return toDate(account.refreshTokenExpiresAt);

  // TikTok is the one platform that already stores its refresh-token life in
  // `expiresAt` — `refreshTikTokToken` deliberately never touches that field,
  // so it is the deadline rather than an access-token expiry.
  if (account.platform === 'tiktok') return toDate(account.expiresAt);

  return null;
}
