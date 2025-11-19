import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Refresh LinkedIn access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshLinkedInToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for LinkedIn account. Please reconnect your account.');
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/linkedin/callback`;

  if (!clientId || !clientSecret) {
    throw new Error('LinkedIn client configuration missing');
  }

  const tokenResp = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('LinkedIn token refresh failed:', errorText);
    throw new Error(`Failed to refresh LinkedIn token: ${errorText}`);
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
  const updateData: Partial<SocialAccount> = {
    accessToken: tokenData.access_token,
    isActive: true,
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    updateData.expiresAt = expiresAt;
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed LinkedIn token for account: ${account.accountName}`);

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
  account.isActive = true;

  return tokenData.access_token;
}

