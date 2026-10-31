import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { needsTokenRefresh, refreshAccountToken } from './token-refresh-service';
import { isXTokenExpired } from '@/lib/platforms/x/token';
import { isYouTubeTokenExpired } from '@/lib/platforms/youtube/token';
import { isGoogleBusinessTokenExpired } from '@/lib/platforms/google-business/token';

const adminDb = getAdminDb();

/**
 * Token validation result
 */
export interface TokenValidationResult {
  isValid: boolean;
  willExpireBefore?: Date;
  needsRefresh: boolean;
  canRefresh: boolean;
  error?: string;
  accountId: string;
  platform: string;
  accountName: string;
}

/**
 * Validate token for a single account
 */
export async function validateAccountToken(account: SocialAccount): Promise<TokenValidationResult> {
  const result: TokenValidationResult = {
    isValid: true,
    needsRefresh: false,
    canRefresh: false,
    accountId: account.id,
    platform: account.platform,
    accountName: account.accountName,
  };
  
  // Telegram publishes through Antwork's bot: the account holds no token
  // and nothing about it expires. The health check probes the bot's rights.
  if (account.platform === 'telegram') return result;

  // Check if account has access token
  if (!account.accessToken) {
    result.isValid = false;
    result.error = 'No access token found';
    result.canRefresh = false;
    return result;
  }
  
  // Check if platform supports refresh
  const hasRefreshToken = !!account.refreshToken;
  result.canRefresh = hasRefreshToken;
  
  // Check if token needs refresh
  try {
    result.needsRefresh = needsTokenRefresh(account);
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    // If expiresAt is missing, token is invalid
    result.isValid = false;
    result.error = error instanceof Error ? error.message : 'Token expiration date is missing';
    result.canRefresh = false;
    return result;
  }
  
  // Check expiration date - required
  if (!account.expiresAt) {
    result.isValid = false;
    result.error = 'Token expiration date is missing';
    result.canRefresh = false;
    return result;
  }
  
  const expiresAt = account.expiresAt instanceof Date 
    ? account.expiresAt 
    : (account.expiresAt as { toDate: () => Date }).toDate();
  
  result.willExpireBefore = expiresAt;
  
  // Check if already expired
  if (expiresAt <= new Date()) {
    result.isValid = false;
    result.error = 'Token has expired';
    
    // Can't refresh expired tokens for some platforms
    if (account.platform === 'instagram' || account.platform === 'threads') {
      result.canRefresh = false;
      result.error = 'Token has expired and cannot be refreshed. Please reconnect your account.';
    }
  }
  
  // For platforms that use lastSyncAt instead of expiresAt (X, YouTube)
  // These platforms set expiresAt to 1 year but track actual token age via lastSyncAt
  if (hasRefreshToken && account.lastSyncAt) {
    if (account.platform === 'x' && isXTokenExpired(account)) {
      result.needsRefresh = true;
    } else if (account.platform === 'youtube' && isYouTubeTokenExpired(account)) {
      result.needsRefresh = true;
    } else if (account.platform === 'google_business' && isGoogleBusinessTokenExpired(account)) {
      result.needsRefresh = true;
    }
  }
  
  return result;
}

/**
 * Validate tokens for multiple accounts
 */
export async function validateAccountTokens(accountIds: string[]): Promise<TokenValidationResult[]> {
  const results: TokenValidationResult[] = [];
  
  for (const accountId of accountIds) {
    try {
      const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
      
      if (!accountDoc.exists) {
        results.push({
          isValid: false,
          needsRefresh: false,
          canRefresh: false,
          error: 'Account not found',
          accountId,
          platform: 'unknown',
          accountName: 'Unknown',
        });
        continue;
      }
      
      const accountData = accountDoc.data();
      const account: SocialAccount = {
        id: accountDoc.id,
        ...accountData,
        connectedAt: accountData?.connectedAt?.toDate(),
        lastSyncAt: accountData?.lastSyncAt?.toDate(),
        expiresAt: accountData?.expiresAt?.toDate(),
        lastHealthCheckAt: accountData?.lastHealthCheckAt?.toDate(),
      } as SocialAccount;
      
      const validation = await validateAccountToken(account);
      results.push(validation);
    } catch (error) {
      // error-reporting: log-only — an invalid or unrefreshable token is a
      // product outcome — the account is flagged for reconnection, not a defect
      // here
      results.push({
        isValid: false,
        needsRefresh: false,
        canRefresh: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        accountId,
        platform: 'unknown',
        accountName: 'Unknown',
      });
    }
  }
  
  return results;
}

/**
 * Validate tokens and check if they'll be valid at a future date
 */
export async function validateTokensForScheduledDate(
  accountIds: string[],
  scheduledDate: Date
): Promise<{
  allValid: boolean;
  results: TokenValidationResult[];
  warnings: string[];
  errors: string[];
}> {
  const results = await validateAccountTokens(accountIds);
  const warnings: string[] = [];
  const errors: string[] = [];
  
  for (const result of results) {
    if (!result.isValid) {
      errors.push(`${result.accountName} (${result.platform}): ${result.error || 'Token is invalid'}`);
      continue;
    }
    
    // Check if token will expire before scheduled date
    if (result.willExpireBefore && result.willExpireBefore <= scheduledDate) {
      const daysUntilExpiry = Math.ceil(
        (result.willExpireBefore.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
      );
      const daysUntilScheduled = Math.ceil(
        (scheduledDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
      );
      
      if (result.canRefresh) {
        warnings.push(
          `${result.accountName} (${result.platform}): Token expires in ${daysUntilExpiry} days, but post is scheduled in ${daysUntilScheduled} days. Token will be refreshed automatically.`
        );
      } else {
        errors.push(
          `${result.accountName} (${result.platform}): Token expires in ${daysUntilExpiry} days, but post is scheduled in ${daysUntilScheduled} days. Please reconnect your account.`
        );
      }
    } else if (result.needsRefresh && result.canRefresh) {
      // Token needs refresh but can be refreshed
      warnings.push(
        `${result.accountName} (${result.platform}): Token needs refresh. Will be refreshed automatically before publishing.`
      );
    }
  }
  
  return {
    allValid: errors.length === 0,
    results,
    warnings,
    errors,
  };
}

/**
 * Auto-refresh tokens that need refresh before scheduling
 */
export async function ensureTokensValidForScheduledDate(
  accountIds: string[],
  scheduledDate: Date
): Promise<{
  refreshed: number;
  failed: number;
  results: Array<{ accountId: string; success: boolean; error?: string }>;
}> {
  const results: Array<{ accountId: string; success: boolean; error?: string }> = [];
  let refreshed = 0;
  let failed = 0;
  
  // Get accounts
  const accounts: SocialAccount[] = [];
  for (const accountId of accountIds) {
    try {
      const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
      if (accountDoc.exists) {
        const accountData = accountDoc.data();
        accounts.push({
          id: accountDoc.id,
          ...accountData,
          connectedAt: accountData?.connectedAt?.toDate(),
          lastSyncAt: accountData?.lastSyncAt?.toDate(),
          expiresAt: accountData?.expiresAt?.toDate(),
          lastHealthCheckAt: accountData?.lastHealthCheckAt?.toDate(),
        } as SocialAccount);
      }
    } catch (error) {
      // error-reporting: log-only — an invalid or unrefreshable token is a
      // product outcome — the account is flagged for reconnection, not a defect
      // here
      console.error(`Error fetching account ${accountId}:`, error);
    }
  }
  
  // Refresh tokens that need it
  for (const account of accounts) {
    try {
      const validation = await validateAccountToken(account);
      
      // Only refresh if token will expire before scheduled date or needs refresh now
      const needsRefresh = validation.needsRefresh || 
        (validation.willExpireBefore && validation.willExpireBefore <= scheduledDate);
      
      if (needsRefresh && validation.canRefresh) {
        const refreshResult = await refreshAccountToken(account);
        results.push({
          accountId: account.id,
          success: refreshResult.success,
          error: refreshResult.error,
        });
        
        if (refreshResult.success) {
          refreshed++;
        } else {
          failed++;
        }
      } else {
        results.push({
          accountId: account.id,
          success: true, // No refresh needed
        });
      }
    } catch (error) {
      // error-reporting: log-only — an invalid or unrefreshable token is a
      // product outcome — the account is flagged for reconnection, not a defect
      // here
      // Account validation failed (e.g., missing expiresAt)
      results.push({
        accountId: account.id,
        success: false,
        error: error instanceof Error ? error.message : 'Validation failed',
      });
      failed++;
    }
  }
  
  return {
    refreshed,
    failed,
    results,
  };
}
