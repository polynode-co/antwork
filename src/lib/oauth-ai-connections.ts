import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { forgetOAuthGrants } from '@/lib/api-v1/oauth-grant';

/**
 * A user's AI connections: the OAuth grants an MCP client holds for them, read
 * from `oauth_refresh_tokens` (`user_id` + `client_id`, written by the agent
 * service when a sign-in completes and on every refresh rotation).
 *
 * Nothing here ever returns a document id: a refresh token's id is the hash
 * the agent looks it up by, and an access token names its grant by it. The
 * browser gets a client id, a name and dates, never a token or its hash.
 */

const TOKENS = 'oauth_refresh_tokens';
const CLIENTS = 'oauth_clients';
/** Firestore's cap is 500 writes a batch. */
const BATCH = 400;

export function timestampMillis(value: unknown): number {
  if (!value) return 0;
  const withToDate = value as { toDate?: () => Date };
  if (typeof withToDate.toDate === 'function') return withToDate.toDate().getTime();
  const ms = new Date(value as string).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/** A token that can still refresh: never revoked (or rotated) and unexpired. */
export function isLiveToken(data: Record<string, unknown>, nowMs: number): boolean {
  if (data.revoked_at || data.disconnected_at) return false;
  return timestampMillis(data.expires_at) > nowMs;
}

/** A client id as the agent issues it, and nothing that could name a path. */
export function isClientIdShape(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && !value.includes('/');
}

/**
 * End one user's connection to one AI client, now.
 *
 * Every unexpired token this user holds for the client is marked, not only the
 * live head, so no rotated predecessor can be revived as the parent of an
 * unused successor, and `disconnected_at` tells the agent to refuse a refresh
 * even inside the rotation grace (`verify_refresh_token_detailed`). An access
 * token names its grant and is checked on every request (`grant_is_live`,
 * `isOAuthGrantLive`), so it stops within those checks' few-second cache.
 *
 * Only documents whose `user_id` is this user are read or written: a client id
 * shared by several people's grants is ended for this one alone.
 *
 * Returns false when the user has no live grant for the client, which the
 * route answers 404 whether the client exists for someone else or not at all.
 */
export async function disconnectAiClient(userId: string, clientId: string): Promise<boolean> {
  const snap = await adminDb.collection(TOKENS).where('user_id', '==', userId).get();
  const nowMs = Date.now();
  const ours = snap.docs.filter((doc) => {
    const data = doc.data();
    return data.user_id === userId && data.client_id === clientId && timestampMillis(data.expires_at) > nowMs;
  });
  if (!ours.some((doc) => isLiveToken(doc.data(), nowMs))) return false;

  const now = new Date(nowMs);
  for (let i = 0; i < ours.length; i += BATCH) {
    const batch = adminDb.batch();
    for (const doc of ours.slice(i, i + BATCH)) {
      batch.update(doc.ref, {
        // Kept when set: it is when rotation retired that token.
        ...(doc.data().revoked_at ? {} : { revoked_at: now }),
        disconnected_at: now,
        rotated_to: FieldValue.delete(),
      });
    }
    await batch.commit();
  }

  // The same as /oauth/revoke's disconnect: this client was last used by this
  // user, so the stamp that says so goes. Someone else's stamp stays.
  const clientRef = adminDb.collection(CLIENTS).doc(clientId);
  const client = await clientRef.get();
  if (client.exists && client.data()?.last_active_user_id === userId) {
    await clientRef.update({ last_active_user_id: FieldValue.delete() });
  }

  forgetOAuthGrants();
  return true;
}
