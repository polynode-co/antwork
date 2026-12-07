import { adminDb } from '@/lib/firebase-admin';

/**
 * Whether the grant an OAuth access token names can still refresh.
 *
 * Access tokens live an hour, so their lifetime cannot be what ends them. Each
 * names its grant (`rt`: the `oauth_refresh_tokens` id of the refresh token
 * issued with it), and every request checks it, the way the agent service does
 * (`agent-service/app/oauth/storage.py`, `grant_is_live`): rotation marks a
 * token `revoked_at` and points `rotated_to` at its successor, so the grant is
 * live while that chain ends at an unexpired token that was never revoked. A
 * /revoke, a disconnect or a deleted account ends the chain.
 */

const MAX_HOPS = 8;
const CACHE_MS = 5_000;
const liveUntil = new Map<string, number>();

function millis(value: unknown): number {
  if (!value) return 0;
  const withToDate = value as { toDate?: () => Date };
  if (typeof withToDate.toDate === 'function') return withToDate.toDate().getTime();
  return new Date(value as string).getTime();
}

/** Drop this instance's live answers, after a disconnect ends a grant here. */
export function forgetOAuthGrants(): void {
  liveUntil.clear();
}

export async function isOAuthGrantLive(grant: string): Promise<boolean> {
  const now = Date.now();
  if ((liveUntil.get(grant) ?? 0) > now) return true;

  let current: unknown = grant;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (typeof current !== 'string' || !current || current.includes('/')) break;
    const doc = await adminDb.collection('oauth_refresh_tokens').doc(current).get();
    const data = doc.exists ? doc.data() : undefined;
    if (!data || !(millis(data.expires_at) > now)) break;
    if (!data.revoked_at) {
      if (liveUntil.size > 10_000) liveUntil.clear();
      liveUntil.set(grant, now + CACHE_MS);
      return true;
    }
    current = data.rotated_to;
  }
  liveUntil.delete(grant);
  return false;
}
