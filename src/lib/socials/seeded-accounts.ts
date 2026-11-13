/**
 * Demo accounts seeded for a platform or directory reviewer (`seedTag`, e.g.
 * `claude-reviewer-multi`) carry placeholder tokens that no platform accepts.
 * The nightly sweeps (health check, token refresh, metrics) skip them: asking
 * Meta about a placeholder answers "Cannot parse access token" every night and
 * only adds noise to the refresh-failure logs.
 */
export function isSeededAccount(data: { seedTag?: unknown } | undefined | null): boolean {
  return typeof data?.seedTag === 'string' && data.seedTag.length > 0;
}

/**
 * Meta's own reason from a Graph error body (`error.message`), or null. Kept
 * in our refresh errors so the logs say why a token died: a password change,
 * the app removed in the user's settings, a deleted account. It names no
 * token or secret.
 */
export function metaErrorReason(body: string): string | null {
  try {
    const message = (JSON.parse(body) as { error?: { message?: unknown } }).error?.message;
    return typeof message === 'string' && message.trim() ? message.trim().slice(0, 200) : null;
  } catch {
    // error-reporting: log-only — a non-JSON body has no reason to keep
    return null;
  }
}
