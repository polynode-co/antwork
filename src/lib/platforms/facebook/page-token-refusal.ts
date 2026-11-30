/**
 * Facebook refusing a Page's access token for an upload ("This Page access
 * token belongs to a Page that …", `isFacebookPageTokenMismatch`) once is
 * treated as a one-off: the next attempt published (prd 2026-11-07). A Page
 * that stays refused fails every scheduled post the same way (prd 2026-11-30,
 * #3659), so the second refusal in a row is a reconnect.
 *
 * The account keeps `facebookPageTokenRefusedAt`, written by each refusal and
 * cleared by the next successful publish. A reconnect rewrites `connectedAt`,
 * so a mark older than the last connect does not count: the refusal after a
 * reconnect is a first one again.
 */

function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/** Whether this account already met the refusal, with no successful publish or reconnect since. */
export function isRepeatedFacebookPageTokenRefusal(account: {
  facebookPageTokenRefusedAt?: unknown;
  connectedAt?: unknown;
}): boolean {
  const refusedAt = toMillis(account.facebookPageTokenRefusedAt);
  if (refusedAt === null) return false;
  const connectedAt = toMillis(account.connectedAt);
  return connectedAt === null || refusedAt > connectedAt;
}
