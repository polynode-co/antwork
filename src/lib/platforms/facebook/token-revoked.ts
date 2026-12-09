import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { isFacebookCheckpoint } from '@/lib/platforms/common/error-parser';
import type { SocialAccount } from '@/types/database';

/**
 * Facebook's answer for a Page token it will never accept again: OAuth code
 * 190 with no subcode (the token is invalid) or one of
 *   460  the password behind the Page changed,
 *   463  the session expired,
 *   467  the person logged out, or the token was otherwise invalidated,
 *   492  the person is no longer an admin of the Page.
 * Nothing refreshes a Page token, so only a reconnect brings it back.
 *
 * Not the checkpoint (190/459, "log in to www.facebook.com"): the owner clears
 * that on facebook.com and the same token works again.
 */
export const FACEBOOK_REVOKED_TOKEN_SUBCODES: ReadonlySet<number> = new Set([460, 463, 467, 492]);

type GraphError = { code?: number; error_subcode?: number; message?: string };

function graphError(body: string): GraphError | undefined {
  try {
    const error = (JSON.parse(body) as { error?: unknown }).error;
    return error && typeof error === 'object' ? (error as GraphError) : undefined;
  } catch {
    // error-reporting: log-only — a non-JSON body is not one of Facebook's token answers
    return undefined;
  }
}

/**
 * The reason (`190` or `190/<subcode>`) when a Graph error body says the Page
 * token is revoked for good, else null.
 */
export function facebookRevokedTokenReason(body: string): string | null {
  const error = graphError(body);
  if (error?.code !== 190) return null;
  if (isFacebookCheckpoint(error.message ?? '')) return null;
  const subcode = error.error_subcode;
  if (subcode !== undefined && !FACEBOOK_REVOKED_TOKEN_SUBCODES.has(subcode)) return null;
  return subcode === undefined ? '190' : `190/${subcode}`;
}

/**
 * Tell the account's owner and their integrations that the Page needs a
 * reconnect: the `account.needs_reconnect` webhook (and Slack notice) and the
 * `social_account_token_expired` product event. The reconnect email follows
 * from the health check, which emits `social_account_token_expiring` for every
 * account at `needs_reconnection`.
 *
 * Called once, on the move into `needs_reconnection`; the caller checks that.
 */
export async function announceFacebookTokenRevoked(account: SocialAccount, reason: string): Promise<void> {
  await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
  await captureServer(account.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED, {
    platform: 'facebook',
    account_id: account.id,
    workspace_id: account.workspaceId ?? null,
    reason: `facebook_token_revoked:${reason}`,
  });
}

/**
 * Mark a Page whose token Facebook revoked as needing a reconnect, from a read
 * that met the refusal outside the health check (the post fetcher). The same
 * `tokenHealthStatus` the health check writes, so the Reconnect prompt shows
 * and the next health check sends the email, before a scheduled post fails.
 */
export async function markFacebookTokenRevoked(account: SocialAccount, reason: string): Promise<void> {
  if (account.tokenHealthStatus === 'needs_reconnection') return;
  try {
    await getAdminDb().collection('social_accounts').doc(account.id).update({
      tokenHealthStatus: 'needs_reconnection',
      lastHealthCheckAt: Timestamp.now(),
    });
    await announceFacebookTokenRevoked(account, reason);
  } catch (error) {
    // error-reporting: log-only — the mark is a head start on the nightly
    // health check, which probes the same token and marks it anyway.
    console.warn(`[Facebook] could not mark account ${account.id} for reconnection:`, error instanceof Error ? error.message : error);
  }
}
