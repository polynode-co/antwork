import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Refresh TikTok access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshTikTokToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for TikTok account. Please reconnect your account.');
  }

  const clientId = process.env.TIKTOK_CLIENT_ID;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  const redirectUri = `${process.env.APP_URL}/api/socials/tiktok/callback`;

  if (!clientId || !clientSecret) {
    throw new Error('TikTok client configuration missing');
  }

  const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_key: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('TikTok token refresh failed:', errorText);
    throw new Error(`Failed to refresh TikTok token: ${errorText}`);
  }

  const tokenData = await tokenResp.json();
  const access_token = tokenData.data?.access_token || tokenData.access_token;
  const refresh_token = tokenData.data?.refresh_token || tokenData.refresh_token;
  const expires_in = tokenData.data?.expires_in || tokenData.expires_in;

  if (!access_token) {
    throw new Error('TikTok token refresh response missing access_token');
  }

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: access_token,
    isActive: true,
    lastSyncAt: Timestamp.now(),
  };

  if (refresh_token) {
    updateData.refreshToken = refresh_token;
  }

  // IMPORTANT: Don't update expiresAt on access token refresh
  // expiresAt should track the REFRESH TOKEN expiration (1 year), not the access token (24 hours)
  // Access tokens are refreshed automatically, so we only care about when the refresh token expires
  // The refresh token expiration is set when the account is first connected and shouldn't change

  await accountRef.update(updateData);
  console.log(`✓ Refreshed TikTok access token for account: ${account.accountName} (expires in ${expires_in || 86400} seconds / ${((expires_in || 86400) / 3600).toFixed(1)} hours). Refresh token and expiresAt remain unchanged.`);

  // Update the account object with new token for immediate use
  account.accessToken = access_token;
  if (refresh_token) {
    account.refreshToken = refresh_token;
  }
  // Don't update expiresAt in memory either - it should stay as the refresh token expiration
  account.isActive = true;

  return access_token;
}

