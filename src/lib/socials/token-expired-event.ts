import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import type { SocialAccount } from '@/types/database';

/**
 * Count a connection that stopped refreshing (`social_account_token_expired`).
 *
 * Called where the account changes state, not by the jobs that find it there:
 * the nightly refresh, the health check and an on-demand refresh can each be
 * the first to meet the refusal, and the others then skip the account. The
 * caller checks that it is a change, so a dead account is counted once.
 *
 * `reason` is the provider's own words, which say whether a reconnect helps.
 */
export function recordTokenExpired(account: SocialAccount, reason: string): Promise<void> {
  return captureServer(account.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED, {
    platform: account.platform,
    account_id: account.id,
    workspace_id: account.workspaceId ?? null,
    reason,
  });
}
