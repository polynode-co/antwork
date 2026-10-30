import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';

/**
 * Google OAuth for Business Profile, the YouTube pattern on its own client
 * (`GOOGLE_BUSINESS_CLIENT_ID` / `_SECRET`, in a GCP project allowlisted for the
 * Business Profile APIs).
 *
 * Access tokens last an hour; the refresh token does not expire once the
 * consent screen is published. While a consent screen is in Testing mode
 * Google expires refresh tokens after seven days (`invalid_grant` below, read
 * as a reconnect).
 *
 * One consent can connect several locations, each its own `social_accounts`
 * document holding a copy of the same tokens. Each refreshes on its own.
 */

export const GOOGLE_BUSINESS_SCOPE = 'https://www.googleapis.com/auth/business.manage';

export function googleBusinessRedirectUri(): string {
  // Registered on the OAuth client exactly as written: the path segment is
  // `google-business`, not the platform key `google_business`.
  return `${process.env.APP_URL}/api/socials/google-business/callback`;
}

/** A year: the refresh token has no expiry of its own to track (see youtube/token.ts). */
export function googleBusinessExpiresAt(hasRefreshToken: boolean, expiresInSeconds?: number): Timestamp {
  return hasRefreshToken
    ? Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000))
    : Timestamp.fromDate(new Date(Date.now() + (expiresInSeconds || 3600) * 1000));
}

export async function refreshGoogleBusinessToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for Google Business Profile account. Please reconnect your account.');
  }
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('Google Business Profile client configuration missing');
  }

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    let errorData: { error?: string; error_description?: string } = {};
    try {
      errorData = JSON.parse(errorText) as { error?: string; error_description?: string };
    } catch {
      // error-reporting: log-only — a body that is not JSON; the raw text is used instead
      errorData = { error: 'unknown', error_description: errorText };
    }
    // The grant is gone: revoked, the password changed, or seven days passed
    // while the consent screen is in Testing. Only a reconnect fixes it.
    if (errorData.error === 'invalid_grant' || errorData.error === 'unauthorized_client' || errorData.error === 'invalid_client') {
      throw new Error(
        `Google Business Profile account needs to be reconnected. The refresh token has expired or been revoked (401): ${errorData.error} - ${errorData.error_description || 'Unauthorized'}`,
      );
    }
    throw new Error(`Failed to refresh Google Business Profile token (${tokenResp.status}): ${errorData.error || 'unknown'} - ${errorData.error_description || errorText}`);
  }

  const tokenData = (await tokenResp.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const expiresAt = googleBusinessExpiresAt(Boolean(account.refreshToken || tokenData.refresh_token), tokenData.expires_in);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true,
    // When the access token was issued: `isGoogleBusinessTokenExpired` reads it.
    lastSyncAt: Timestamp.now(),
    expiresAt,
  };
  if (tokenData.refresh_token) updateData.refreshToken = tokenData.refresh_token;
  await getAdminDb().collection('social_accounts').doc(account.id).update(updateData);

  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) account.refreshToken = tokenData.refresh_token;
  // What was persisted, not the hour the access token lives (see youtube/token.ts).
  account.expiresAt = expiresAt.toDate();
  account.isActive = true;
  return tokenData.access_token;
}

/**
 * Whether the access token is due a refresh: issued 45 minutes ago or more,
 * read from `lastSyncAt` because `expiresAt` tracks the refresh token.
 */
export function isGoogleBusinessTokenExpired(account: SocialAccount): boolean {
  if (!account.refreshToken) return false;
  const raw = account.lastSyncAt as unknown;
  let lastSync: Date | null = null;
  if (raw instanceof Date) lastSync = raw;
  else if (raw && typeof raw === 'object' && 'toDate' in raw) lastSync = (raw as { toDate: () => Date }).toDate();
  if (!lastSync) return true;
  return lastSync.getTime() <= Date.now() - 45 * 60 * 1000;
}
