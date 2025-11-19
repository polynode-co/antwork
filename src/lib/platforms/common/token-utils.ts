import type { SocialAccount } from '@/types/database';

/**
 * Helper function to check if a token is expired or about to expire
 * Returns true if token needs refresh (within buffer time)
 * For TikTok, uses a longer buffer (1 hour) since tokens expire in 24 hours
 */
export function isTokenExpired(account: SocialAccount, bufferMinutes: number = 5): boolean {
  if (!account.expiresAt) {
    // No expiration date - if we have refresh token, assume we can refresh
    return !!account.refreshToken;
  }
  
  // Handle both Date and Firestore Timestamp types
  let expiresAt: Date;
  if (account.expiresAt instanceof Date) {
    expiresAt = account.expiresAt;
  } else if (account.expiresAt && typeof account.expiresAt === 'object' && 'toDate' in account.expiresAt) {
    // Firestore Timestamp
    expiresAt = (account.expiresAt as { toDate: () => Date }).toDate();
  } else {
    // Unknown type, assume expired if we have refresh token
    return !!account.refreshToken;
  }
  
  // For TikTok, use 1 hour buffer since access tokens expire in 24 hours
  // This ensures we refresh proactively before expiration
  const effectiveBuffer = account.platform === 'tiktok' ? 60 : bufferMinutes;
  
  // Refresh if token expires within buffer time
  const bufferTime = new Date(Date.now() + effectiveBuffer * 60 * 1000);
  return expiresAt <= bufferTime;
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
    console.error(`Failed to refresh ${platform} token:`, error);
    // Return original token - let the API call fail and handle error there
    return account.accessToken;
  }
}

