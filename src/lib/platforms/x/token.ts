import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { reportServerError } from '@/lib/server-error-reporting';

const adminDb = getAdminDb();

/**
 * Refresh X access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshXToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for X account. Please reconnect your account.');
  }

  // Re-fetch the latest refresh token from Firestore to avoid race conditions.
  // X rotates refresh tokens on every use (old token becomes permanently invalid),
  // so if another process already refreshed this account, we must use the new token.
  let refreshToken = account.refreshToken;
  try {
    const latestDoc = await adminDb.collection('social_accounts').doc(account.id).get();
    const latestData = latestDoc.data();
    if (latestData?.refreshToken && latestData.refreshToken !== account.refreshToken) {
      console.log(`ℹ️ X refresh token was updated by another process for ${account.accountName}, using latest token`);
      refreshToken = latestData.refreshToken;
      account.refreshToken = latestData.refreshToken;
      // Also update access token if it was refreshed
      if (latestData.accessToken) {
        account.accessToken = latestData.accessToken;
      }
    }
  } catch (fetchError) {
    // error-reporting: log-only — diagnostic re-read; the outcome below is the
    // same either way
    console.warn('Failed to re-fetch latest refresh token, using existing one:', fetchError);
  }

  const basicAuth = Buffer.from(
    `${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`
  ).toString('base64');

  const tokenResp = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    let errorData: { error?: string; error_description?: string } = {};
    
    try {
      errorData = JSON.parse(errorText);
    } catch {
      // error-reporting: log-only — the 401 handler on the call below performs
      // the real refresh and marks the account for reconnection
      // If not JSON, use the raw text
    }
    
    console.error('X token refresh failed:', {
      status: tokenResp.status,
      statusText: tokenResp.statusText,
      error: errorText,
      accountId: account.id,
      accountName: account.accountName
    });
    
    // Only clear tokens if the refresh token itself is confirmed invalid (not just access token)
    // X API returns specific errors for invalid refresh tokens
    if (tokenResp.status === 400 || tokenResp.status === 401) {
      const isInvalidRefreshToken = errorData.error === 'invalid_grant' ||
                                    (errorData.error === 'invalid_request' &&
                                     (errorText.includes('refresh_token') ||
                                      errorText.includes('Value passed for the token was invalid')));

      if (isInvalidRefreshToken) {
        // Before giving up, re-fetch from Firestore one more time.
        // Another process (e.g. cron job) may have rotated the refresh token
        // AFTER our initial fetch but BEFORE our API call, making our copy stale.
        try {
          const retryDoc = await adminDb.collection('social_accounts').doc(account.id).get();
          const retryData = retryDoc.data();
          if (retryData?.refreshToken && retryData.refreshToken !== refreshToken) {
            console.log(`🔄 X refresh token was rotated by another process for ${account.accountName}, retrying with latest token`);
            const retryResp = await fetch('https://api.x.com/2/oauth2/token', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Authorization': `Basic ${basicAuth}`,
              },
              body: new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: retryData.refreshToken,
              }),
            });

            if (retryResp.ok) {
              // Retry succeeded - save new tokens and return
              const retryTokenData = await retryResp.json() as {
                access_token: string;
                refresh_token?: string;
                expires_in?: number;
                token_type: 'bearer';
              };

              const retryAccountRef = adminDb.collection('social_accounts').doc(account.id);
              const retryUpdateData: Record<string, unknown> = {
                accessToken: retryTokenData.access_token,
                isActive: true,
                tokenHealthStatus: 'healthy',
                lastSyncAt: admin.firestore.Timestamp.now(),
              };
              if (retryTokenData.refresh_token) {
                retryUpdateData.refreshToken = retryTokenData.refresh_token;
              }
              if (account.refreshToken || retryTokenData.refresh_token) {
                retryUpdateData.expiresAt = admin.firestore.Timestamp.fromDate(
                  new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
                );
              }
              await retryAccountRef.update(retryUpdateData);

              account.accessToken = retryTokenData.access_token;
              if (retryTokenData.refresh_token) account.refreshToken = retryTokenData.refresh_token;
              account.isActive = true;

              console.log(`✓ X token refresh succeeded on retry for account: ${account.accountName}`);
              return retryTokenData.access_token;
            } else {
              console.error(`X token refresh retry also failed for ${account.accountName}:`, await retryResp.text());
            }
          } else {
            console.log(`X refresh token unchanged in Firestore for ${account.accountName} (token prefix: ${refreshToken.substring(0, 8)}...) — token is genuinely invalid`);
          }
        } catch (retryError) {
          // error-reporting: log-only — diagnostic re-read; the outcome below is
          // the same either way
          console.error('Failed to retry X token refresh after re-fetch:', retryError);
        }

        console.error(`⚠️ X refresh token is permanently invalid for account ${account.accountName}. Account needs reconnection.`);

        // Mark account health status but DON'T delete tokens.
        try {
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            tokenHealthStatus: 'needs_reconnection',
            lastSyncAt: admin.firestore.Timestamp.now(),
          });
        } catch (updateError) {
          // Reported, for the same reason as Pinterest's: this write is the only
          // thing that surfaces "reconnect your X account" to the user. Losing it
          // means every scheduled post keeps failing with no explanation.
          await reportServerError(updateError, 'x.mark_token_unhealthy', {
            accountId: account.id,
          })
        }

        throw new Error(`X account needs to be reconnected. The refresh token has expired or been revoked. Please reconnect your X account in the social media settings.`);
      }

      // For other 400/401 errors that aren't refresh token issues, throw but don't clear tokens
      // This might be a temporary issue or configuration problem
      console.warn(`X token refresh returned ${tokenResp.status}, but refresh token may still be valid. Error: ${errorText}`);
    }

    throw new Error(`Failed to refresh X token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  // IMPORTANT: X API may rotate refresh tokens, so always save the new refresh_token if provided
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true, // Ensure account is marked as active after successful refresh
    lastSyncAt: admin.firestore.Timestamp.now(), // Update lastSyncAt to track when token was refreshed
  };

  // Always update refresh token if provided (X may rotate it)
  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
    console.log(`✓ X refresh token rotated for account: ${account.accountName}`);
  } else {
    // If no new refresh token provided, keep the existing one
    console.log(`ℹ️ X API did not return new refresh token, keeping existing one for account: ${account.accountName}`);
  }

  // X access tokens expire in 2 hours, but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`X access token refreshed (expires in ${tokenData.expires_in || 7200} seconds / ${((tokenData.expires_in || 7200) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ X token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed X token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  // Mirror what was just PERSISTED, not the access token's own life.
  //
  // These disagreed: Firestore got a year (the refresh token never expires),
  // the in-memory object got the ~1-hour access token. Callers that revalidate
  // the returned object — the health-check cron does exactly this — therefore
  // saw an account permanently inside its `expiring_soon` window, which is how
  // a real user was emailed "your YouTube connection expires in 365 days".
  if (updateData.expiresAt) {
    account.expiresAt = (updateData.expiresAt as admin.firestore.Timestamp).toDate();
  }
  account.isActive = true; // Ensure account object reflects active status

  return tokenData.access_token;
}

/**
 * Check if X access token needs refresh
 * X access tokens expire in 2 hours, but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 1.5 hours (90 minutes)
 */
export function isXTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // X access tokens expire in 2 hours, so refresh if older than 1.5 hours (90 minutes)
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
  
    // Refresh if token is older than 90 minutes (1.5 hours)
    // X access tokens expire in 2 hours, so this gives us a 30-minute buffer
    const ninetyMinutesAgo = new Date(Date.now() - 90 * 60 * 1000);
    return lastSync <= ninetyMinutesAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

