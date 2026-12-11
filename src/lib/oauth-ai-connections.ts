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
const AUTH_REQUESTS = 'oauth_auth_requests';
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
  return (await endGrants(userId, clientId)) > 0;
}

/**
 * End every AI connection one user holds, now: "Sign out everywhere"
 * (`POST /api/user/sign-out-everywhere`). The same marks as
 * {@link disconnectAiClient}, on every client's tokens, so each client's next
 * MCP call and its refresh are refused and it has to sign in again.
 *
 * A consent this user approved whose code no client has exchanged yet goes
 * too (`oauth_auth_requests`, ten-minute life), or it would become a new
 * grant right after.
 *
 * Returns how many clients held a live grant.
 */
export async function disconnectAllAiClients(userId: string): Promise<number> {
  const ended = await endGrants(userId, null);
  const pending = await adminDb.collection(AUTH_REQUESTS).where('user_id', '==', userId).get();
  for (let i = 0; i < pending.docs.length; i += BATCH) {
    const batch = adminDb.batch();
    for (const doc of pending.docs.slice(i, i + BATCH)) batch.delete(doc.ref);
    await batch.commit();
  }
  return ended;
}

/** Mark this user's unexpired tokens, for one client or (null) all of them; answers how many clients were live. */
async function endGrants(userId: string, clientId: string | null): Promise<number> {
  const snap = await adminDb.collection(TOKENS).where('user_id', '==', userId).get();
  const nowMs = Date.now();
  const ours = snap.docs.filter((doc) => {
    const data = doc.data();
    return (
      data.user_id === userId &&
      (clientId === null || data.client_id === clientId) &&
      timestampMillis(data.expires_at) > nowMs
    );
  });
  const liveClients = new Set<string>();
  for (const doc of ours) {
    const data = doc.data();
    if (isLiveToken(data, nowMs) && typeof data.client_id === 'string') liveClients.add(data.client_id);
  }
  // One client with nothing live: its 404 must not write anything.
  if (clientId !== null && liveClients.size === 0) return 0;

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
  const clientIds = new Set<string>();
  for (const doc of ours) {
    const id = doc.data().client_id;
    if (isClientIdShape(id)) clientIds.add(id);
  }
  for (const id of clientIds) {
    const clientRef = adminDb.collection(CLIENTS).doc(id);
    const client = await clientRef.get();
    if (client.exists && client.data()?.last_active_user_id === userId) {
      await clientRef.update({ last_active_user_id: FieldValue.delete() });
    }
  }

  forgetOAuthGrants();
  return liveClients.size;
}
