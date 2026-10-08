/**
 * The platform account ids an account picker greys out as "already connected".
 *
 * On a reconnect the account being reconnected is left OUT, so the user can
 * pick it again and refresh its token. The session's `reauthAccountId` is the
 * Firestore doc id (both the web app's `/api/socials/<docId>/reauthenticate`
 * and MCP's `reauthUrl` pass that), while the picker compares PLATFORM ids, so
 * the exclusion has to happen at the doc. Filtering the platform ids against
 * the doc id matched nothing, and an account still marked active (a LinkedIn
 * token that is only `expiring_soon`) stayed greyed out in its own reconnect,
 * with no way to finish it (2026-10-08).
 *
 * The platform-id comparison is kept as well, for any caller that passes one.
 */
export function pickerConnectedIds(
  docs: ReadonlyArray<{ id: string; data(): { accountId?: unknown } }>,
  reauthAccountId: unknown
): string[] {
  const reauth = typeof reauthAccountId === 'string' && reauthAccountId ? reauthAccountId : null
  return docs
    .filter((doc) => !reauth || (doc.id !== reauth && String(doc.data().accountId) !== reauth))
    .map((doc) => String(doc.data().accountId))
}
