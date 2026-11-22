import { getAdminDb } from '@/lib/firebase-admin'

/**
 * Where a refused callback should send the user when an earlier delivery of
 * the same connect already got through.
 *
 * Google (and LinkedIn) answer a second use of an authorization code with a
 * plain `invalid_grant`, the same word as an expired code, so the token
 * endpoint cannot tell a replay from a dead code. The browser follows the LAST
 * response, though: on prd 2026-11-22 a YouTube callback hit twice 16s apart
 * with one code sent the person to `error=token_exchange_failed`, over a first
 * delivery that had already stored the channels for the picker (#3226).
 *
 * So before calling a refusal a failure, look at what the same person did on
 * the same platform and workspace in the last `SIBLING_WINDOW_MS`:
 *
 *  - an `oauth_sessions` document: the sibling reached the account picker, and
 *    the user is sent to that picker (`select=<platform>&sessionId=`);
 *  - a `social_accounts` document whose `connectedAt` is that recent: the
 *    sibling connected it outright, and the user lands on the success toast.
 *
 * Fail-soft: any read error answers `null`, and the caller reports the
 * refusal as it did before.
 */
export const SIBLING_WINDOW_MS = 2 * 60 * 1000

function toMillis(value: unknown): number | null {
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis()
  }
  return null
}

export async function findSiblingConnect(args: {
  platform: string
  workspaceId: string
  /** The billing owner, as the callbacks store it in `userId` / `ownerId`. */
  userId?: string | null
  /** The person who connected, when it differs from the owner (`connectedBy`). */
  actorId?: string | null
  now?: number
}): Promise<string | null> {
  if (!args.userId || !args.workspaceId) return null
  const now = args.now ?? Date.now()
  const since = now - SIBLING_WINDOW_MS
  const actorId = args.actorId || args.userId
  const connections = `${process.env.APP_URL}/workspace/${args.workspaceId}/connections`

  try {
    const db = getAdminDb()
    // Equality filters only, so no composite index; a workspace holds a
    // handful of live sessions per platform at most.
    const sessions = await db
      .collection('oauth_sessions')
      .where('workspaceId', '==', args.workspaceId)
      .where('platform', '==', args.platform)
      .get()
    const session = sessions.docs
      .map((doc) => ({ id: doc.id, data: doc.data(), created: toMillis(doc.data().createdAt) }))
      .filter(
        (s) =>
          s.data.userId === args.userId &&
          (s.data.actorId ?? s.data.userId) === actorId &&
          s.created !== null &&
          s.created >= since &&
          (toMillis(s.data.expiresAtTimestamp) ?? 0) > now
      )
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))[0]
    if (session) {
      return `${connections}?select=${encodeURIComponent(args.platform)}&sessionId=${encodeURIComponent(session.id)}`
    }

    const accounts = await db
      .collection('social_accounts')
      .where('workspaceId', '==', args.workspaceId)
      .where('platform', '==', args.platform)
      .get()
    const connected = accounts.docs.some((doc) => {
      const data = doc.data()
      const ms = toMillis(data.connectedAt)
      return data.ownerId === args.userId && data.isActive !== false && ms !== null && ms >= since
    })
    if (connected) return `${connections}?success=${encodeURIComponent(args.platform)}_connected`
  } catch (error) {
    // error-reporting: log-only — a best-effort read; without it the refusal
    // is reported exactly as before.
    console.error('[sibling-connect] lookup failed', error)
  }
  return null
}
