import { ensureTokensValidForScheduledDate, validateTokensForScheduledDate } from '@/lib/services/token-validation-service';

/**
 * Can this account's token publish at `at`? The check `createPosts` runs on
 * every target it schedules, for one account: an invalid token is
 * `token_invalid`, a refreshable one is refreshed now and `token_refresh_failed`
 * when that fails. Null when the post can go.
 *
 * The web's `PUT /api/posts/update` runs it when a draft is scheduled, so a
 * draft sent from the composer in place (2026-11-20, `planDraftSend`) is
 * refused for a dead connection exactly as the fresh copy it used to create
 * was, with the same code and "Please reconnect" sentence.
 */
export interface TokenGateRefusal {
  error: string;
  code: 'token_invalid' | 'token_refresh_failed';
  failedAccounts: Array<{ accountId: string; accountName?: string; platform?: string; error: string }>;
}

const platformLabel = (platform: string | undefined) =>
  platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : '';

export async function sendTokenRefusal(accountId: string, at: Date): Promise<TokenGateRefusal | null> {
  const validation = await validateTokensForScheduledDate([accountId], at);
  const invalid = validation.results.find((r) => !r.isValid);
  if (invalid) {
    const name = invalid.accountName || accountId;
    return {
      // The sentence the composer built from the create route's `failedAccounts`.
      error: `Please reconnect: ${name}${invalid.platform ? ` (${platformLabel(invalid.platform)})` : ''}`,
      code: 'token_invalid',
      failedAccounts: [{ accountId, accountName: invalid.accountName, platform: invalid.platform, error: invalid.error || 'Token is invalid' }],
    };
  }
  if (validation.warnings.length === 0) return null;
  const refresh = await ensureTokensValidForScheduledDate([accountId], at);
  if (refresh.failed === 0) return null;
  return {
    error: 'Unable to refresh this account. Please reconnect it.',
    code: 'token_refresh_failed',
    failedAccounts: [{ accountId, error: 'Unable to refresh this account. Please reconnect it.' }],
  };
}
