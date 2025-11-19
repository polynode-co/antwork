import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Refresh Reddit access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshRedditToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for Reddit account. Please reconnect your account.');
  }

  const clientId = process.env.REDDIT_CLIENT_ID;
  const clientSecret = process.env.REDDIT_CLIENT_SECRET;
  const userAgent = `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`;

  if (!clientId || !clientSecret) {
    throw new Error('Reddit client configuration missing');
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const tokenResp = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
      'User-Agent': userAgent,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('Reddit token refresh failed:', errorText);
    throw new Error(`Failed to refresh Reddit token: ${errorText}`);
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
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(), // Update lastSyncAt to track when token was refreshed
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  // Reddit access tokens expire in 1 day (24 hours), but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`Reddit access token refreshed (expires in ${tokenData.expires_in || 86400} seconds / ${((tokenData.expires_in || 86400) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ Reddit token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed Reddit token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    account.expiresAt = expiresAt;
  }

  return tokenData.access_token;
}

/**
 * Check if Reddit access token needs refresh
 * Reddit access tokens expire in 1 day (24 hours), but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 20 hours (to give 4-hour buffer)
 */
export function isRedditTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // Reddit access tokens expire in 24 hours, so refresh if older than 20 hours
  if (account.lastSyncAt) {
    let lastSync: Date;
    if (account.lastSyncAt instanceof Date) {
      lastSync = account.lastSyncAt;
    } else if (account.lastSyncAt && typeof account.lastSyncAt === 'object' && 'toDate' in account.lastSyncAt) {
      // Firestore Timestamp
      lastSync = (account.lastSyncAt as { toDate: () => Date }).toDate();
    } else {
      // Unknown type, assume needs refresh if we have refresh token
      return true;
    }
    
    // Refresh if token is older than 20 hours
    // Reddit access tokens expire in 24 hours, so this gives us a 4-hour buffer
    const twentyHoursAgo = new Date(Date.now() - 20 * 60 * 60 * 1000);
    return lastSync <= twentyHoursAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

