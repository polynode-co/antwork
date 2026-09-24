import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { isXTokenExpired } from '@/lib/platforms/x/token';
import { hasRefreshTokenCeiling } from '@/lib/socials/refresh-token-ceiling';

const adminDb = getAdminDb();

/**
 * Health check result
 */
export interface HealthCheckResult {
  accountId: string;
  platform: string;
  accountName: string;
  isHealthy: boolean;
  tokenHealthStatus: 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection';
  error?: string;
  lastSuccessfulCall?: Date;
}

/**
 * Perform lightweight API call to validate token
 * Each platform has a different endpoint for this
 */
async function validateTokenWithAPI(account: SocialAccount): Promise<boolean> {
  if (!account.accessToken) {
    return false;
  }
  
  try {
    switch (account.platform) {
      case 'linkedin': {
        // Get user profile - use /v2/me endpoint (same as callback) with LinkedIn-Version header
        const response = await fetch('https://api.linkedin.com/v2/me', {
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'LinkedIn-Version': '202601',
          },
        });
        
        if (!response.ok) {
          // error-reporting: log-only — reads the error body for the health
          // report; the fallback string is itself a valid diagnosis.
          const errorText = await response.text().catch(() => 'Unable to read error response');
          let errorData: { error?: string; error_description?: string; message?: string } = {};
          
          // Try to parse error as JSON
          try {
            errorData = JSON.parse(errorText) as { error?: string; error_description?: string; message?: string };
          } catch {
            // error-reporting: log-only — probes a value that may not be JSON;
            // the fallback below handles it
            // If not JSON, use raw text
            errorData = { message: errorText };
          }
          
          console.error(`LinkedIn token validation failed for account ${account.accountName} [accountId: ${account.id}]:`, {
            status: response.status,
            statusText: response.statusText,
            error: errorData.error,
            errorDescription: errorData.error_description,
            message: errorData.message,
            rawResponse: errorText.substring(0, 500), // Limit response length
          });
        }
        
        return response.ok;
      }
      
      case 'x': {
        // X access tokens expire in 2 hours. Don't refresh here — that rotates the
        // refresh token and can cause race conditions with the refresh-tokens cron.
        // If the access token is expired, report as unhealthy and let the health-check
        // handler (or refresh-tokens cron) handle the refresh properly.
        if (isXTokenExpired(account) && account.refreshToken) {
          // Token is expired but has refresh token — mark as needing refresh (not broken)
          return false;
        }

        // Token should still be valid, validate with API call
        const response = await fetch('https://api.x.com/2/users/me', {
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
          },
        });
        return response.ok;
      }
      
      case 'facebook': {
        // Get user info
        const response = await fetch(
          `https://graph.facebook.com/v21.0/me?access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'instagram': {
        // Get user info
        const response = await fetch(
          `https://graph.instagram.com/me?fields=id,username&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'threads': {
        // Get user profile - use /me endpoint with fields parameter (same as callback)
        const fields = 'id,username';
        const response = await fetch(
          `https://graph.threads.net/v1.0/me?fields=${fields}&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'youtube': {
        // Get channel info
        const response = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'tiktok': {
        // Get user info - TikTok requires fields parameter
        // Using minimal fields for validation
        const fields = ['open_id'].join(',');
        const response = await fetch(
          `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`,
          {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
            },
          }
        );
        return response.ok;
      }
      
      case 'pinterest': {
        // Get user info (production API - standard access)
        const response = await fetch('https://api.pinterest.com/v5/user_account', {
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
          },
        });
        return response.ok;
      }
      
      default:
        console.warn(`No health check endpoint defined for platform: ${account.platform} [accountId: ${account.id}]`);
        return true; // Assume healthy if we don't know how to check
    }
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    console.error(`Error validating token for ${account.platform} account ${account.accountName} [accountId: ${account.id}]:`, error);
    return false;
  }
}

/**
 * Check health of a single account.
 *
 * Two stages, because they answer different questions and the second must not
 * be skippable. `judgeAccountHealth` decides from the access token and a live
 * API probe, and returns from six different places; `applyRefreshTokenCeiling`
 * then applies the wall behind that token. Applying the ceiling at each of
 * those returns instead would mean one of them eventually forgets.
 */
export async function checkAccountHealth(account: SocialAccount): Promise<HealthCheckResult> {
  return applyRefreshTokenCeiling(await judgeAccountHealth(account), account);
}

async function judgeAccountHealth(account: SocialAccount): Promise<HealthCheckResult> {
  const result: HealthCheckResult = {
    accountId: account.id,
    platform: account.platform,
    accountName: account.accountName,
    isHealthy: false,
    tokenHealthStatus: 'needs_reconnection',
  };
  
  // Check if account has access token
  if (!account.accessToken) {
    result.error = 'No access token found';
    result.tokenHealthStatus = 'needs_reconnection';
    return result;
  }
  
  // Check expiration first - required field
  if (!account.expiresAt) {
    result.tokenHealthStatus = 'needs_reconnection';
    result.error = 'Token expiration date is missing';
    return result;
  }
  
  const expiresAt = account.expiresAt instanceof Date 
    ? account.expiresAt 
    : (account.expiresAt as { toDate: () => Date }).toDate();
  
  const now = new Date();
  const daysUntilExpiry = (expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  
  // Check if token has actually expired based on expiration date
  const isActuallyExpired = expiresAt <= now;
  
  // Validate token with API call
  const isValid = await validateTokenWithAPI(account);
  
  // If API validation fails, check expiration date to determine correct status
  if (!isValid) {
    result.error = 'Token validation failed';
    
    // If token is actually expired (past expiration date), mark as expired
    if (isActuallyExpired) {
      result.tokenHealthStatus = 'expired';
      return result;
    }
    
    // If expiration date is in the future but API validation failed,
    // this could be a temporary API issue or token revocation
    // Instagram and Threads used to be condemned here on the belief that they
    // "can't refresh tokens". They can — `ig_refresh_token` / `th_refresh_token`
    // take the current access token and return a fresh one. The belief was the
    // same one that made `refreshAccountToken` skip them entirely.
    //
    // It mattered because `needs_reconnection` is a one-way latch: the
    // health-check cron refuses to refresh anything already in that state, so a
    // single failed probe against graph.instagram.com — a blip, a rate limit —
    // permanently condemned an account whose token was still valid and still
    // refreshable. They now fall through to the ordinary date-based judgement
    // below, which is what every other refreshable platform gets.

    // For platforms that use lastSyncAt (X, YouTube), the fake expiresAt (1 year)
    // doesn't reflect actual token validity. If API validation failed after a
    // proactive refresh attempt, the token is genuinely expired.
    if (account.platform === 'x' || account.platform === 'youtube') {
      result.tokenHealthStatus = account.refreshToken ? 'expired' : 'needs_reconnection';
      return result;
    }

    // For other platforms, determine status based on expiration date
    if (daysUntilExpiry <= expiringSoonThresholdDays(account.platform)) {
      result.tokenHealthStatus = 'expiring_soon';
    } else {
      result.tokenHealthStatus = 'healthy';
    }
    // Still mark as unhealthy since API validation failed
    return result;
  }
  
  // API validation passed - determine status based on expiration date
  if (isActuallyExpired) {
    result.tokenHealthStatus = 'expired';
    result.error = 'Token has expired';
    return result;
  } else if (daysUntilExpiry <= expiringSoonThresholdDays(account.platform)) {
    result.tokenHealthStatus = 'expiring_soon';
  } else {
    result.tokenHealthStatus = 'healthy';
  }
  
  result.isHealthy = true;
  result.lastSuccessfulCall = new Date();
  
  return result;
}

/**
 * A working access token still cannot outlive the refresh token behind it.
 *
 * LinkedIn and Pinterest roll `expiresAt` forward on every refresh, so the
 * judgement above sees ~60 days of runway indefinitely and answers `healthy`
 * right up to the day the one-year refresh token dies. The account then fails
 * to refresh and flips straight to `needs_reconnection`, with the first warning
 * arriving after the fact.
 *
 * This is the only place that knows the wall exists, so it only ever makes the
 * verdict worse, never better: an account already `expired` or
 * `needs_reconnection` for its own reasons stays that way.
 */
function applyRefreshTokenCeiling(
  result: HealthCheckResult,
  account: SocialAccount,
): HealthCheckResult {
  const ceiling = account.refreshTokenExpiresAt;
  if (!ceiling || !hasRefreshTokenCeiling(account.platform)) {
    return result;
  }

  const ceilingDate = ceiling instanceof Date
    ? ceiling
    : (ceiling as { toDate: () => Date }).toDate();
  const daysLeft = (ceilingDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000);

  if (daysLeft <= 0) {
    // Past the wall. No refresh can succeed, so this is the user's to fix.
    result.isHealthy = false;
    result.tokenHealthStatus = 'needs_reconnection';
    result.error = result.error ?? 'Refresh token has expired; the account must be reconnected';
    return result;
  }

  if (
    daysLeft <= expiringSoonThresholdDays(account.platform) &&
    result.tokenHealthStatus === 'healthy'
  ) {
    result.tokenHealthStatus = 'expiring_soon';
  }

  return result;
}

/**
 * Days before expiry at which a connection is flagged `expiring_soon`.
 *
 * Platforms whose tokens we can refresh unattended get a long runway: the
 * refresher has weeks to succeed, and the badge is the user's only warning if
 * it keeps failing. Platforms that cannot refresh need the user to act
 * personally, so a shorter, more urgent window is appropriate.
 *
 * These thresholds came from the deleted notify-expiring cron, which computed
 * them and then wrote them to a Firestore collection nothing read. They now
 * drive `tokenHealthStatus`, which the connections table and account detail
 * view actually render.
 */
function expiringSoonThresholdDays(platform: string): number {
  // A warning is only useful if it is proportionate to the token's life. 30
  // days against Instagram's 60-day token badged a perfectly healthy account
  // as expiring for HALF of every cycle — and while the publish gate keyed off
  // "not healthy", that also made it unpublishable for half its life.
  //
  // Instagram and Threads are the same 60-day self-replacing model, so they get
  // the same window. Facebook keeps 7 because nothing refreshes it at all: the
  // warning is the only thing standing between the user and a dead connection.
  if (platform === 'threads' || platform === 'facebook' || platform === 'instagram') return 7;
  return 30;
}

/**
 * Check health of all active accounts
 */
export async function checkAllAccountsHealth(): Promise<{
  total: number;
  healthy: number;
  unhealthy: number;
  results: HealthCheckResult[];
}> {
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
      refreshTokenExpiresAt: data.refreshTokenExpiresAt?.toDate(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate(),
    } as SocialAccount;
  });
  
  const results: HealthCheckResult[] = [];
  let healthy = 0;
  let unhealthy = 0;
  
  for (const account of accounts) {
    const healthCheck = await checkAccountHealth(account);
    results.push(healthCheck);
    
    // Update account with health status
    // Note: Don't update isActive here - let the refresh logic handle it after refresh attempts
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    await accountRef.update({
      tokenHealthStatus: healthCheck.tokenHealthStatus,
      lastHealthCheckAt: Timestamp.now(),
      // A connection that answers its platform is not dead, so the run of
      // unrecoverable sweeps that silenced its warning ends here. Written on
      // the healthy path only: the unhealthy path cannot increment from here,
      // because whether the user is the only remedy is not known until the
      // cron has tried to refresh. That lives in api/cron/health-check.
      ...(healthCheck.isHealthy ? { unrecoverableSweeps: 0 } : {}),
    });
    
    if (healthCheck.isHealthy) {
      healthy++;
    } else {
      unhealthy++;
    }
  }
  
  return {
    total: accounts.length,
    healthy,
    unhealthy,
    results,
  };
}


