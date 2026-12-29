import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { reportServerError } from '@/lib/server-error-reporting';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

const adminDb = getAdminDb();

function requestToken(refreshToken: string): Promise<Response> {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('YouTube client configuration missing');
  }

  return fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
}

/**
 * Whether Google still honours the channel's permission. Writes nothing, so it
 * can ask about a paused account without waking it. `revoked` only on Google's
 * `invalid_grant`: an error about Antwork's own client says nothing about the
 * user's permission, and is `unknown` like an outage.
 */
export async function youtubeGrantState(refreshToken: string | undefined | null): Promise<'valid' | 'revoked' | 'unknown'> {
  if (!refreshToken) return 'revoked';
  try {
    const response = await requestToken(refreshToken);
    if (response.ok) return 'valid';
    const body = (await response.json()) as { error?: string };
    return body.error === 'invalid_grant' ? 'revoked' : 'unknown';
  } catch (error) {
    // error-reporting: log-only — Google did not answer; the caller asks again on its next run.
    console.warn('[youtube] permission check failed:', error);
    return 'unknown';
  }
}

/**
 * The permission is gone at Google: schedule the deletion of what was stored
 * under it. Never throws, the refresh's own error is what the caller needs; a
 * stamp that did not write is made by the daily `stampRevokedChannels`.
 */
async function stampRevoked(accountId: string): Promise<void> {
  try {
    const ref = adminDb.collection('social_accounts').doc(accountId);
    const stamp = youtubeDeletionStamp((await ref.get()).data(), 'revoked');
    if (Object.keys(stamp).length > 0) await ref.update(stamp);
  } catch (error) {
    await reportServerError(error, 'youtube_deletion.stamp_revoked');
  }
}

/**
 * Refresh YouTube access token using refresh token
 * Updates the account object with the new token
 */
export async function refreshYouTubeToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for YouTube account. Please reconnect your account.');
  }

  const tokenResp = await requestToken(account.refreshToken);

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    let errorData: { error?: string; error_description?: string } = {};
    
    // Try to parse error as JSON
    try {
      errorData = JSON.parse(errorText) as { error?: string; error_description?: string };
    } catch {
      // error-reporting: log-only — probes a body that may not be JSON; the raw
      // text is used instead
      // If not JSON, use raw text
      errorData = { error: 'unknown', error_description: errorText };
    }
    
    // Log structured error information
    console.error('YouTube token refresh failed:', {
      status: tokenResp.status,
      statusText: tokenResp.statusText,
      error: errorData.error,
      errorDescription: errorData.error_description,
      rawResponse: errorText,
    });
    
    if (errorData.error === 'invalid_grant') await stampRevoked(account.id);

    // Check for non-retryable errors
    if (errorData.error === 'unauthorized_client' || 
        errorData.error === 'invalid_grant' ||
        errorData.error === 'invalid_client') {
      throw new Error(`YouTube account needs to be reconnected. The refresh token has expired or been revoked. Please reconnect your YouTube account in the social media settings. Error: ${errorData.error} - ${errorData.error_description || 'Unauthorized'}`);
    }
    
    throw new Error(`Failed to refresh YouTube token: ${errorData.error || 'unknown'} - ${errorData.error_description || errorText}`);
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
    lastSyncAt: Timestamp.now(), // Update lastSyncAt to track when token was refreshed
  };

  // YouTube may not return a new refresh token, keep existing one if not provided
  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`YouTube access token refreshed (expires in ${tokenData.expires_in || 3600} seconds / ${((tokenData.expires_in || 3600) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ YouTube token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed YouTube token for account: ${account.accountName}`);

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
    account.expiresAt = (updateData.expiresAt as Timestamp).toDate();
  }
  account.isActive = true;

  return tokenData.access_token;
}

/**
 * Check if YouTube access token needs refresh
 * YouTube access tokens expire in 1 hour, but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 45 minutes (to give 15-minute buffer)
 */
export function isYouTubeTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // YouTube access tokens expire in 1 hour, so refresh if older than 45 minutes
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
    
    // Refresh if token is older than 45 minutes
    // YouTube access tokens expire in 1 hour, so this gives us a 15-minute buffer
    const fortyFiveMinutesAgo = new Date(Date.now() - 45 * 60 * 1000);
    return lastSync <= fortyFiveMinutesAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

