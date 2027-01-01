import { getAdminDb } from '@/lib/firebase-admin';
import { metaErrorReason } from '@/lib/socials/seeded-accounts';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { isInstagramCheckpoint, isMetaRefreshRevoked } from '@/lib/platforms/common/error-parser';
import { recordTokenExpired } from '@/lib/socials/token-expired-event';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { isUnifiedLogin } from './graph-host';

const adminDb = getAdminDb();

/**
 * Check if Instagram access token is expired or about to expire (within 7 days)
 * Instagram tokens can be refreshed if they're at least 24 hours old but not expired
 * Returns true if token needs refresh
 */
export function isInstagramTokenExpired(account: SocialAccount): boolean {
  // A Unified Login token (Business Integration System User) never expires and
  // has no refresh grant: `ig_refresh_token` is graph.instagram.com's. The
  // health probe is what finds one revoked (`needs_reconnection`).
  if (isUnifiedLogin(account)) return false;
  if (!account.expiresAt) {
    // No expiration date - assume valid but log warning
    console.warn(`Instagram account ${account.accountName} has no expiration date set`);
    return false;
  }
  
  // Handle both Date and Firestore Timestamp types
  let expiresAt: Date;
  if (account.expiresAt instanceof Date) {
    expiresAt = account.expiresAt;
  } else if (account.expiresAt && typeof account.expiresAt === 'object' && 'toDate' in account.expiresAt) {
    // Firestore Timestamp
    expiresAt = (account.expiresAt as { toDate: () => Date }).toDate();
  } else {
    // Unknown type, assume valid
    return false;
  }
  
  // Refresh if token expires within 7 days (to ensure we refresh before it expires)
  // Instagram requires token to be at least 24 hours old to refresh
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const isExpired = expiresAt <= sevenDaysFromNow;
  
  if (isExpired) {
    const daysUntilExpiry = Math.ceil((expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    console.warn(`Instagram token for ${account.accountName} is expired or expiring soon (${daysUntilExpiry} days)`);
  }
  
  return isExpired;
}

/**
 * Refresh Instagram long-lived access token
 * Instagram tokens can be refreshed if they're at least 24 hours old but not expired
 * Refreshing gives another 60 days
 * Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-4---refresh-a-long-lived-token
 */
export async function refreshInstagramToken(account: SocialAccount): Promise<string> {
  if (!account.accessToken) {
    throw new Error('No access token available for Instagram account. Please reconnect your account.');
  }

  // Nothing to refresh on Unified Login (see `isInstagramTokenExpired`), and
  // sending its token to graph.instagram.com would only fail and flag it.
  if (isUnifiedLogin(account)) return account.accessToken;

  const clientSecret = process.env.INSTAGRAM_CLIENT_SECRET || process.env.FACEBOOK_CLIENT_SECRET;
  if (!clientSecret) {
    throw new Error('Instagram client secret not configured');
  }

  // Refresh the long-lived token
  // Endpoint: GET /access_token?grant_type=ig_refresh_token&access_token={long-lived-token}
  const refreshResponse = await fetch(
    `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${account.accessToken}`,
    {
      method: 'GET',
    }
  );

  if (!refreshResponse.ok) {
    const errorText = await refreshResponse.text();
    console.error('Instagram token refresh failed:', errorText);
    
    // If refresh fails, token might be expired (can't refresh expired tokens)
    if (refreshResponse.status === 400 || refreshResponse.status === 401) {
      const errorTextLower = errorText.toLowerCase();
      const saysExpired = errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'));
      if (isMetaRefreshRevoked(errorText) || (saysExpired && !isInstagramCheckpoint(errorText))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        // Flag it, do not dismantle it. Setting `isActive: false` removes the
        // document from BOTH crons' `isActive == true` queries and from the
        // Socials page, which holds the only Reconnect button — so the user
        // could never recover the account. Deleting the token throws away the
        // credential a later refresh might still have used.
        //
        // `token-refresh-service` states this rule explicitly for its own
        // failure path; this one contradicted it.
        await accountRef.update({
          tokenHealthStatus: 'needs_reconnection',
        });
        
        // Meta's reason rides along (a password change, the app removed, a
        // deleted account), so the logs say why the token died.
        const reason = metaErrorReason(errorText);
        const message = `Instagram access token has expired and cannot be refreshed. Please reconnect your Instagram account in Settings > Social Connections.${reason ? ` (Instagram said: ${reason})` : ''}`;

        // Announced here, because a publish or a metrics read can meet the
        // refusal before the crons, which then skip the account. The status
        // moves in memory too, so `token-refresh-service` does not announce
        // the same change again.
        if (account.tokenHealthStatus !== 'needs_reconnection') {
          account.tokenHealthStatus = 'needs_reconnection';
          await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
          await recordTokenExpired(account, message);
        }
        throw new Error(message);
      }
    }
    
    throw new Error(`Failed to refresh Instagram token: ${errorText}`);
  }

  const tokenData = await refreshResponse.json() as {
    access_token: string;
    token_type: string;
    expires_in: number;
  };

  if (!tokenData.access_token) {
    throw new Error('Instagram token refresh response missing access_token');
  }

  // Calculate new expiration time (60 days from now)
  const expiresAt = new Date(Date.now() + (tokenData.expires_in || 5184000) * 1000);

  // Update account in Firestore with new token
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  await accountRef.update({
    accessToken: tokenData.access_token,
    expiresAt,
    isActive: true,
    lastSyncAt: Timestamp.now(),
  });

  console.log(`✓ Refreshed Instagram token for account: ${account.accountName} (expires in ${tokenData.expires_in || 5184000} seconds / ${((tokenData.expires_in || 5184000) / 86400).toFixed(1)} days)`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  account.expiresAt = expiresAt;
  account.isActive = true;

  return tokenData.access_token;
}

