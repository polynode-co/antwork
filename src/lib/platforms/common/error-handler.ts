import type { SocialAccount } from '@/types/database';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

/**
 * Error types that indicate token issues
 */
export interface TokenError {
  isTokenError: boolean;
  isExpired: boolean;
  isRevoked: boolean;
  needsReconnection: boolean;
  errorMessage: string;
}

/**
 * Check if an error indicates a token issue
 */
export function isTokenError(error: unknown, platform: string): TokenError {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const errorText = errorMessage.toLowerCase();
  
  const result: TokenError = {
    isTokenError: false,
    isExpired: false,
    isRevoked: false,
    needsReconnection: false,
    errorMessage,
  };
  
  // Check for token-related error patterns
  const tokenErrorPatterns = [
    'token',
    'authentication',
    'authorization',
    'unauthorized',
    'forbidden',
    'expired',
    'invalid',
    'revoked',
    'session',
    'access denied',
  ];
  
  const hasTokenErrorPattern = tokenErrorPatterns.some(pattern => 
    errorText.includes(pattern)
  );
  
  if (!hasTokenErrorPattern) {
    return result;
  }
  
  result.isTokenError = true;
  
  // Check for specific error types
  const expiredPatterns = ['expired', 'expiration', 'expire'];
  const revokedPatterns = ['revoked', 'invalid_grant', 'invalid token', 'session has expired'];
  const needsReconnectionPatterns = [
    'please reconnect',
    'needs to be reconnected',
    'reconnect your account',
    'invalid_grant',
    'session has expired',
  ];
  
  result.isExpired = expiredPatterns.some(pattern => errorText.includes(pattern));
  result.isRevoked = revokedPatterns.some(pattern => errorText.includes(pattern));
  result.needsReconnection = needsReconnectionPatterns.some(pattern => errorText.includes(pattern)) ||
                               result.isRevoked ||
                               (result.isExpired && platform === 'instagram');
  
  return result;
}

/**
 * Handle token error by updating account status
 */
export async function handleTokenError(
  account: SocialAccount,
  error: TokenError
): Promise<void> {
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    tokenHealthStatus: 'needs_reconnection',
    lastHealthCheckAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  
  if (error.needsReconnection || error.isRevoked) {
    // Clear tokens and mark as inactive
    updateData.isActive = false;
    updateData.accessToken = admin.firestore.FieldValue.delete();
    updateData.refreshToken = admin.firestore.FieldValue.delete();
    updateData.expiresAt = admin.firestore.FieldValue.delete();
  } else if (error.isExpired) {
    // Mark as expired but keep tokens (might be able to refresh)
    updateData.tokenHealthStatus = 'expired';
  }
  
  await accountRef.update(updateData);
  
  console.log(`Updated account ${account.accountName} (${account.platform}) status due to token error:`, {
    needsReconnection: error.needsReconnection,
    isExpired: error.isExpired,
    isRevoked: error.isRevoked,
  });
}

/**
 * Attempt token refresh on 401/403 errors
 */
export async function attemptTokenRefreshOnError(
  account: SocialAccount,
  error: unknown,
  refreshTokenFn?: (account: SocialAccount) => Promise<string>
): Promise<{ refreshed: boolean; newToken?: string; error?: string }> {
  const tokenError = isTokenError(error, account.platform);
  
  if (!tokenError.isTokenError) {
    return { refreshed: false };
  }
  
  // Don't attempt refresh if token is revoked or needs reconnection
  if (tokenError.needsReconnection || tokenError.isRevoked) {
    await handleTokenError(account, tokenError);
    return {
      refreshed: false,
      error: tokenError.errorMessage,
    };
  }
  
  // Attempt refresh if we have a refresh function and refresh token
  if (refreshTokenFn && account.refreshToken) {
    try {
      console.log(`Attempting to refresh ${account.platform} token for account ${account.accountName} after error...`);
      const newToken = await refreshTokenFn(account);
      console.log(`✓ Successfully refreshed ${account.platform} token after error`);
      return {
        refreshed: true,
        newToken,
      };
    } catch (refreshError) {
      const refreshErrorMessage = refreshError instanceof Error ? refreshError.message : String(refreshError);
      console.error(`Failed to refresh ${account.platform} token after error:`, refreshErrorMessage);
      
      // Check if refresh error indicates reconnection needed
      const refreshTokenError = isTokenError(refreshError, account.platform);
      if (refreshTokenError.needsReconnection) {
        await handleTokenError(account, refreshTokenError);
      }
      
      return {
        refreshed: false,
        error: refreshErrorMessage,
      };
    }
  }
  
  // Can't refresh, handle the error
  await handleTokenError(account, tokenError);
  return {
    refreshed: false,
    error: tokenError.errorMessage,
  };
}

/**
 * Standardize error messages for user-facing display
 */
export function getUserFriendlyError(error: unknown, platform: string): string {
  const errorMessage = error instanceof Error ? error.message : String(error);
  const tokenError = isTokenError(error, platform);
  
  if (tokenError.needsReconnection) {
    return `Your ${platform} account needs to be reconnected. Please go to Settings > Social Connections and reconnect your account.`;
  }
  
  if (tokenError.isExpired) {
    return `Your ${platform} account token has expired. Please reconnect your account.`;
  }
  
  if (tokenError.isTokenError) {
    return `Authentication error with ${platform}. Please reconnect your account.`;
  }
  
  // Return original error message for non-token errors
  return errorMessage;
}
