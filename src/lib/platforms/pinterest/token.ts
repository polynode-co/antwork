import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { reportServerError } from '@/lib/server-error-reporting';
import type { SocialAccount } from '@/types/database';
import { emitAccountEvent } from '@/lib/webhooks/emit';

const adminDb = getAdminDb();

/**
 * Get Pinterest API base URL
 * Uses the production API
 */
export function getPinterestApiBaseUrl(): string {
  // Always the production API
  return 'https://api.pinterest.com';
}

/**
 * Whether Pinterest's answer to a refresh means only reconnecting can fix it.
 *
 * Code 283 ("authorization grant is invalid": revoked) and code 28 ("Refresh
 * token is expired.": past its year). Anything else (a 5xx, a rate limit, a
 * body that is not JSON) may pass on the next try, so it stays retryable.
 */
export function isPinterestRefreshRefusedForGood(errorText: string): boolean {
  let code: unknown;
  try {
    code = (JSON.parse(errorText || '{}') as { code?: unknown }).code;
  } catch {
    // error-reporting: log-only — a body that is not JSON is not one of the
    // refusals below; the caller throws the raw text as a retryable error
    code = undefined;
  }
  return code === 283 || code === 28 || /authorization grant is invalid|refresh token is expired/i.test(errorText);
}

/**
 * Refresh Pinterest access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshPinterestToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for Pinterest account. Please reconnect your account.');
  }

  const clientId = process.env.PINTEREST_CLIENT_ID;
  const clientSecret = process.env.PINTEREST_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('Pinterest client configuration missing');
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const apiBaseUrl = getPinterestApiBaseUrl();

  const tokenResp = await fetch(`${apiBaseUrl}/v5/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('Pinterest token refresh failed:', errorText);
    
    if (isPinterestRefreshRefusedForGood(errorText)) {
      const errorMsg = 'Pinterest refresh token is invalid or expired. Please reconnect your Pinterest account.';
      
      // Mark account as needing reconnection
      try {
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        // Flag it, do not dismantle it. `isActive: false` removes the document
        // from both crons' `isActive == true` queries and from the Socials
        // page, which holds the only Reconnect button — so the user could never
        // recover the account. `token-refresh-service` states this rule for its
        // own failure path; this one contradicted it.
        await accountRef.update({
          tokenHealthStatus: 'needs_reconnection',
        });
        if (account.tokenHealthStatus !== 'needs_reconnection') {
          await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
        }
        console.log(`Flagged Pinterest account ${account.id} for reconnection due to invalid token`);
      } catch (updateError) {
        // Reported. This write is what marks the account inactive so the user is
        // told to reconnect. If it fails the token stays invalid, every future
        // post fails the same way, and nothing ever tells anyone why.
        await reportServerError(updateError, 'pinterest.mark_account_inactive', {
          accountId: account.id,
        })
      }

      throw new Error(errorMsg);
    }
    
    throw new Error(`Failed to refresh Pinterest token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true,
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  if (tokenData.expires_in) {
    // Convert expires_in (seconds) to Firestore Timestamp
    const expiresAt = Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`Pinterest token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 86400).toFixed(1)} days)`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed Pinterest token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    // Convert expires_in (seconds) to Date for the account object
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);
    account.expiresAt = expiresAt;
  }
  account.isActive = true;

  return tokenData.access_token;
}

