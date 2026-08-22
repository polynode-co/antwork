import type { SocialAccount } from '@/types/database';

/**
 * Get platform-specific token expiration buffer time in minutes
 */
export function getTokenExpirationBuffer(platform: string): number {
  switch (platform) {
    case 'tiktok':
      return 30 * 24 * 60; // 30 days buffer (refresh tokens expire in 1 year, notify users in advance)
    case 'x':
      return 90; // 90 minutes buffer (tokens expire in 2 hours, checked via lastSyncAt)
    case 'youtube':
      return 45; // 45 minutes buffer (tokens expire in 1 hour, checked via lastSyncAt)
    case 'instagram':
      return 7 * 24 * 60; // 7 days buffer (tokens expire in 60 days)
    case 'threads':
      return 7 * 24 * 60; // 7 days buffer (tokens expire in 60 days)
    case 'linkedin':
    case 'pinterest':
      return 7 * 24 * 60; // 7 days buffer (LinkedIn tokens expire in 60 days)
    default:
      // 7 days, not minutes: a daily cron with a minutes-wide window can only
      // refresh a token that happens to expire inside that window, i.e. never.
      return 7 * 24 * 60;
  }
}

/**
 * Helper function to check if a token is expired or about to expire
 * Returns true if token needs refresh (within buffer time)
 * Uses platform-specific buffer times for better accuracy
 * 
 * Requires expiresAt to be set - throws error if missing
 */
export function isTokenExpired(account: SocialAccount, bufferMinutes?: number): boolean {
  if (!account.expiresAt) {
    throw new Error(`Token expiration date (expiresAt) is required for ${account.platform} account ${account.accountName}`);
  }
  
  // Convert Firestore Timestamp to Date if needed
  const expiresAt = account.expiresAt instanceof Date 
    ? account.expiresAt 
    : (account.expiresAt as { toDate: () => Date }).toDate();
  
  // Use platform-specific buffer if not provided
  const effectiveBuffer = bufferMinutes ?? getTokenExpirationBuffer(account.platform);
  
  // Refresh if token expires within buffer time
  const bufferTime = new Date(Date.now() + effectiveBuffer * 60 * 1000);
  return expiresAt <= bufferTime;
}

/**
 * Get token health status based on expiration
 * Uses tokenHealthStatus if available, otherwise calculates from expiresAt
 * 
 * Requires expiresAt to be set - throws error if missing
 */
export function getTokenHealthStatus(account: SocialAccount): 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection' {
  // Use existing tokenHealthStatus if available
  if (account.tokenHealthStatus) {
    return account.tokenHealthStatus;
  }
  
  if (!account.accessToken) {
    return 'needs_reconnection';
  }
  
  if (!account.expiresAt) {
    throw new Error(`Token expiration date (expiresAt) is required for ${account.platform} account ${account.accountName}`);
  }
  
  // Convert Firestore Timestamp to Date if needed
  const expiresAt = account.expiresAt instanceof Date 
    ? account.expiresAt 
    : (account.expiresAt as { toDate: () => Date }).toDate();
  
  const now = new Date();
  const daysUntilExpiry = (expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  
  if (expiresAt <= now) {
    // Already expired
    if (account.platform === 'instagram' || account.platform === 'threads') {
      // Can't refresh expired tokens for these platforms
      return 'needs_reconnection';
    }
    return account.refreshToken ? 'expired' : 'needs_reconnection';
  }
  
  if (daysUntilExpiry <= 7) {
    return 'expiring_soon';
  }
  
  return 'healthy';
}

/**
 * Proactively refresh token if expired or about to expire
 * Returns the access token (refreshed or original)
 * This function will be updated after platform-specific refresh functions are extracted
 */
export async function ensureValidToken(
  account: SocialAccount,
  platform: string,
  refreshTokenFn?: (account: SocialAccount) => Promise<string>
): Promise<string> {
  if (!account.accessToken) {
    throw new Error(`No access token found for ${platform} account: ${account.accountName}`);
  }

  // Check if token needs refresh (uses platform-specific buffer time)
  if (!isTokenExpired(account, 5)) {
    return account.accessToken;
  }

  // Token is expired or about to expire, try to refresh
  if (!account.refreshToken) {
    throw new Error(`No refresh token available for ${platform} account. Please reconnect your account.`);
  }

  if (!refreshTokenFn) {
    console.warn(`No refresh function available for platform: ${platform}`);
    return account.accessToken;
  }

  console.log(`Refreshing ${platform} token for account ${account.accountName}...`);

  try {
    return await refreshTokenFn(account);
  } catch (error) {
    // error-reporting: log-only — deliberate: the original token is returned so
    // the API call below fails with the platform's own status, which is what
    // classifies the account as needing reconnection. Reporting here would file
    // an issue for every expired token, which is a product outcome and not a
    // defect.
    console.error(`Failed to refresh ${platform} token:`, error);
    return account.accessToken;
  }
}

