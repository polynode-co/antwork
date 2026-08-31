import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { refreshLinkedInToken } from '@/lib/platforms/linkedin/token';
import { refreshXToken } from '@/lib/platforms/x/token';
import { refreshYouTubeToken } from '@/lib/platforms/youtube/token';
import { refreshInstagramToken } from '@/lib/platforms/instagram/token';
import { refreshTikTokToken } from '@/lib/platforms/tiktok/token';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { refreshThreadsToken } from '@/lib/platforms/threads/token';
import { isTokenExpired } from '@/lib/platforms/common/token-utils';
import { isXTokenExpired } from '@/lib/platforms/x/token';
import { isYouTubeTokenExpired } from '@/lib/platforms/youtube/token';
import { isInstagramTokenExpired } from '@/lib/platforms/instagram/token';
import { isThreadsTokenExpired } from '@/lib/platforms/threads/token';

const adminDb = getAdminDb();

/**
 * Platform-specific refresh functions
 */
const REFRESH_FUNCTIONS: Record<string, (account: SocialAccount) => Promise<string>> = {
  linkedin: refreshLinkedInToken,
  x: refreshXToken,
  youtube: refreshYouTubeToken,
  instagram: refreshInstagramToken,
  tiktok: refreshTikTokToken,
  pinterest: refreshPinterestToken,
  threads: refreshThreadsToken,
  // Note: Facebook uses long-lived tokens that are refreshed automatically by Meta
};

/**
 * Platform-specific expiration check functions
 */
const EXPIRATION_CHECK_FUNCTIONS: Record<string, (account: SocialAccount) => boolean> = {
  linkedin: (account) => isTokenExpired(account, 7 * 24 * 60),
  x: isXTokenExpired,
  youtube: isYouTubeTokenExpired,
  instagram: isInstagramTokenExpired,
  threads: isThreadsTokenExpired,
  tiktok: (account) => isTokenExpired(account, 30 * 24 * 60), // 30 days buffer (refresh token expires in 1 year)
  pinterest: (account) => isTokenExpired(account, 7 * 24 * 60),
  // Facebook: long-lived tokens, no expiration check needed
};

/**
 * Retry configuration for token refresh
 */
interface RetryConfig {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
};

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Refresh token with exponential backoff retry logic
 */
export async function refreshTokenWithRetry(
  account: SocialAccount,
  refreshFn: (account: SocialAccount) => Promise<string>,
  config: RetryConfig = DEFAULT_RETRY_CONFIG
): Promise<string> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      const newToken = await refreshFn(account);
      console.log(`✓ Successfully refreshed ${account.platform} token for account ${account.accountName} (attempt ${attempt + 1})`);
      return newToken;
    } catch (error) {
      // error-reporting: log-only — on the branch that does NOT rethrow. This
      // is a retry loop: a retryable failure loops, and a non-retryable one
      // breaks out to the unconditional throw after the loop. Nothing is
      // swallowed, it just leaves by a different door.
      lastError = error instanceof Error ? error : new Error(String(error));
      console.error(`Token refresh attempt ${attempt + 1}/${config.maxRetries + 1} failed for ${account.platform} account ${account.accountName}:`, lastError.message);
      
      // Don't retry on certain errors (e.g., invalid refresh token)
      // Check for non-retryable errors that indicate the refresh token is invalid/revoked
      const isNonRetryableError = 
        lastError.message.includes('needs to be reconnected') || 
        lastError.message.includes('Please reconnect') ||
        lastError.message.includes('invalid_grant') ||
        lastError.message.includes('unauthorized_client') ||
        lastError.message.includes('invalid_client') ||
        // YouTube-specific: check for OAuth error codes in the message
        (account.platform === 'youtube' && (
          lastError.message.includes('unauthorized_client') ||
          lastError.message.includes('invalid_client')
        ));
      
      if (isNonRetryableError) {
        console.error(`Non-retryable error for ${account.platform} account ${account.accountName}:`, lastError.message);
        throw lastError;
      }
      
      // If this was the last attempt, throw the error
      if (attempt === config.maxRetries) {
        break;
      }
      
      // Calculate delay with exponential backoff
      const delay = Math.min(
        config.initialDelayMs * Math.pow(config.backoffMultiplier, attempt),
        config.maxDelayMs
      );
      
      console.log(`Retrying token refresh for ${account.platform} account ${account.accountName} in ${delay}ms...`);
      await sleep(delay);
    }
  }
  
  // All retries failed
  throw lastError || new Error(`Failed to refresh token after ${config.maxRetries + 1} attempts`);
}

/**
 * Check if account token needs refresh
 * 
 * For platforms that use lastSyncAt (X, YouTube), checks lastSyncAt.
 * For other platforms, requires expiresAt to be set.
 */
export function needsTokenRefresh(account: SocialAccount): boolean {
  const checkFn = EXPIRATION_CHECK_FUNCTIONS[account.platform];
  if (!checkFn) {
    // Platform doesn't support refresh or doesn't have expiration check
    return false;
  }
  
  // Platforms that use lastSyncAt don't require expiresAt
  const usesLastSyncAt = ['x', 'youtube'].includes(account.platform);
  
  if (!usesLastSyncAt && !account.expiresAt) {
    throw new Error(`Token expiration date (expiresAt) is required for ${account.platform} account ${account.accountName}`);
  }
  
  return checkFn(account);
}

/**
 * Refresh token for a single account
 */
export async function refreshAccountToken(account: SocialAccount): Promise<{ success: boolean; error?: string }> {
  const refreshFn = REFRESH_FUNCTIONS[account.platform];
  
  if (!refreshFn) {
    return {
      success: false,
      error: `Token refresh not supported for ${account.platform} accounts`,
    };
  }
  
  if (!account.refreshToken) {
    return {
      success: false,
      error: `No refresh token available for ${account.platform} account`,
    };
  }
  
  try {
    await refreshTokenWithRetry(account, refreshFn);
    
    // Update token health status
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    await accountRef.update({
      tokenHealthStatus: 'healthy',
      lastHealthCheckAt: admin.firestore.Timestamp.now(),
    });
    
    return { success: true };
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to refresh token for ${account.platform} account ${account.accountName}:`, errorMessage);
    
    // Update token health status based on error
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    const updateData: Record<string, admin.firestore.FieldValue | string | boolean> = {
      lastHealthCheckAt: admin.firestore.Timestamp.now(),
    };
    
    const needsReconnection = errorMessage.includes('needs to be reconnected') || 
        errorMessage.includes('Please reconnect') ||
        errorMessage.includes('invalid_grant');
    
    if (needsReconnection) {
      // Deliberately does NOT set isActive = false. Deactivating hides the account
      // from the Socials page (which filters on isActive), and that page holds the
      // only Reconnect button — so the user could never recover it. tokenHealthStatus
      // alone marks it dead; the publishable set filters on that instead.
      updateData.tokenHealthStatus = 'needs_reconnection';
    } else {
      updateData.tokenHealthStatus = 'expired';
    }
    
    await accountRef.update(updateData);
    
    return {
      success: false,
      error: errorMessage,
    };
  }
}

/**
 * Refresh tokens for all accounts that need refresh
 * Returns summary of refresh operations
 */
export async function refreshExpiringTokens(daysAhead: number = 7): Promise<{
  total: number;
  refreshed: number;
  failed: number;
  skipped: number;
  /** `ownerId` rides along so the caller can attribute a failure to a person. */
  results: Array<{ accountId: string; ownerId: string; platform: string; accountName: string; success: boolean; error?: string }>;
}> {
  const results: Array<{ accountId: string; ownerId: string; platform: string; accountName: string; success: boolean; error?: string }> = [];
  
  // Get all active social accounts
  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('isActive', '==', true)
    .get();
  
  const accounts: SocialAccount[] = accountsSnapshot.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate(),
      lastSyncAt: data.lastSyncAt?.toDate(),
      expiresAt: data.expiresAt?.toDate(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate(),
    } as SocialAccount;
  });
  
  let refreshed = 0;
  let failed = 0;
  let skipped = 0;
  
  // Platforms that use lastSyncAt for expiration (access tokens expire in hours, not days)
  // These platforms set expiresAt to 1 year for tracking, so the daysAhead check would always skip them
  const usesLastSyncAt = new Set(['x', 'youtube']);

  for (const account of accounts) {
    // Check if token needs refresh
    if (!needsTokenRefresh(account)) {
      skipped++;
      continue;
    }

    // For platforms that use lastSyncAt (X, YouTube), needsTokenRefresh() already
    // checks if the access token is stale, so skip the expiresAt/daysAhead check
    if (!usesLastSyncAt.has(account.platform)) {
      // Check if token expires within the specified days
      if (!account.expiresAt) {
        console.warn(`Account ${account.id} (${account.platform}) missing expiresAt, skipping refresh`);
        skipped++;
        continue;
      }

      const expiresAt = account.expiresAt instanceof Date
        ? account.expiresAt
        : (account.expiresAt as { toDate: () => Date }).toDate();

      const daysUntilExpiry = (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      if (daysUntilExpiry > daysAhead) {
        skipped++;
        continue;
      }
    }
    
    // Attempt to refresh
    const result = await refreshAccountToken(account);
    
    if (result.success) {
      refreshed++;
    } else {
      failed++;
    }
    
    results.push({
      accountId: account.id,
      ownerId: account.ownerId,
      platform: account.platform,
      accountName: account.accountName,
      success: result.success,
      error: result.error,
    });
  }
  
  return {
    total: accounts.length,
    refreshed,
    failed,
    skipped,
    results,
  };
}
