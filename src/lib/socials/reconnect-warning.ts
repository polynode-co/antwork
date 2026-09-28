/**
 * When a dead connection stops being news.
 *
 * `social_account_token_expiring` is emitted by the health-check cron for a
 * connection only the user can fix. The cron had no memory, so it re-emitted
 * the same warning for the same account on every nightly run, forever, even
 * for a token dead for months: the event said `expiring` and carried a
 * `days_left` far below zero.
 *
 * Nothing downstream could fix that. PostHog's `Social connection expiring`
 * workflow masks per person and platform for 45 days, but the mask is a rate
 * limit, not a stop. It expires, and the next run re-arms it, which would send
 * "your Instagram connection has expired, it takes about ten seconds" to
 * people who left long ago, every 45 days, indefinitely.
 *
 * So the cron needs the memory. It counts consecutive sweeps that found the
 * connection dead and beyond our power to refresh, warns for the first few, and
 * then goes quiet — while leaving the account exactly as it is.
 */

/**
 * How many consecutive unrecoverable sweeps still produce a warning.
 *
 * Seven, for two reasons. It is longer than any credible platform outage, so a
 * connection is only ever written off after a week of the platform agreeing it
 * is dead. And it is far shorter than the PostHog workflow's 45-day
 * person-and-platform mask, so the whole run of nightly emits collapses into
 * exactly one email — the warning still lands, it just lands once.
 *
 * The counter resets the moment the connection comes back (see
 * `connection-health-service`, which clears it on any healthy check, and the
 * cron, which clears it after a successful refresh), so a reconnect earns a
 * fresh week of warnings the next time the token dies.
 */
export const MAX_WARNING_SWEEPS = 7;

/**
 * Whether this sweep should still warn about a connection the user must fix.
 *
 * `sweeps` is the count INCLUDING the current run, so the first unrecoverable
 * sweep arrives here as 1 and the seventh as 7.
 *
 * Deliberately not a date comparison against `expiresAt`. That was the obvious
 * shape — "stop warning more than N days past expiry" — and it is wrong twice.
 * An account with no recorded deadline (`days_left` is nullable at two of the
 * three emit sites) has no date to compare and would warn forever, which is the
 * bug. And on Instagram, Threads and Facebook a connection only ever becomes
 * unhealthy at or AFTER its expiry, so any `daysLeft > 0` guard would suppress
 * every warning those platforms can ever produce. Counting sweeps needs neither
 * a deadline nor a platform special case.
 */
export function shouldWarnAboutDeadConnection(sweeps: number): boolean {
  return sweeps <= MAX_WARNING_SWEEPS;
}

/**
 * Whether this connection has gone quiet for good, short of the user acting.
 *
 * The terminal state is this counter and nothing else. It deliberately does NOT
 * set `isActive: false`, which is the flag that looks like it means "stop
 * sweeping this" and does not: the Socials page filters on `isActive` and holds
 * the only Reconnect button, so deactivating a dead account strands the user
 * with no way to recover it. Both `token-refresh-service` and
 * `platforms/instagram/token` say so on their own failure paths, the second
 * because it once did exactly that.
 *
 * Terminal here therefore means "emits nothing", not "is gone". The account
 * keeps its document, its row on the Socials page, its Reconnect button and its
 * `tokenHealthStatus` badge. Only the nightly event stops.
 */
export function isTerminallyQuiet(sweeps: number | undefined): boolean {
  return (sweeps ?? 0) > MAX_WARNING_SWEEPS;
}

/**
 * What the reconnect warning says about a connection the platform has refused.
 *
 * `daysLeft` is read from `expiresAt`, which is when the token WOULD have
 * expired. Once the platform rejects it — a revoked grant, a changed password —
 * that date is fiction. On 2026-09-28 a Pinterest account two and a half days
 * old failed validation, had its refresh refused with `code: 283`, and the
 * email still told its owner the connection "expires in 28 days" while every
 * post to it was already failing. The workflow picks "expires in N days" over
 * "has expired" on `days_left > 0`, so the emit has to say 0.
 *
 * `rejected` is true when the platform itself turned the token down: the
 * validation call failed, or a refresh was attempted and refused. A token that
 * still validates but cannot be renewed (Facebook, the last month of a
 * LinkedIn year) keeps its real countdown — that is the warning working.
 */
export function deadConnectionFacts(
  daysLeft: number | null,
  health: string,
  rejected: boolean
): { days_left: number | null; health: string } {
  if (!rejected) return { days_left: daysLeft, health }
  return {
    days_left: daysLeft === null ? 0 : Math.min(daysLeft, 0),
    health: 'needs_reconnection',
  }
}
