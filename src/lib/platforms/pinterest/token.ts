import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Get Pinterest API base URL
 * Uses sandbox API for trial apps or when explicitly configured
 */
export function getPinterestApiBaseUrl(): string {
  // Check if sandbox is explicitly enabled via environment variable
  const useSandbox = process.env.PINTEREST_USE_SANDBOX === 'true' || 
                     process.env.NEXT_PUBLIC_ENV === 'dev';
  
  return useSandbox 
    ? 'https://api-sandbox.pinterest.com'
    : 'https://api.pinterest.com';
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
    
    // Check if this is a token mismatch error (production token with sandbox API or vice versa)
    const errorData = JSON.parse(errorText || '{}');
    if (errorData.code === 283 || errorText.includes('authorization grant is invalid')) {
      const isSandbox = apiBaseUrl.includes('sandbox');
      const errorMsg = isSandbox
        ? 'Pinterest refresh token was obtained from production OAuth but is being used with sandbox API. Please reconnect your Pinterest account to get sandbox-compatible tokens.'
        : 'Pinterest refresh token is invalid or expired. Please reconnect your Pinterest account.';
      
      // Mark account as needing reconnection
      try {
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          refreshToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        console.log(`Marked Pinterest account ${account.id} as inactive due to token mismatch`);
      } catch (updateError) {
        console.error('Failed to update account status:', updateError);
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
    const expiresAt = admin.firestore.Timestamp.fromDate(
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

