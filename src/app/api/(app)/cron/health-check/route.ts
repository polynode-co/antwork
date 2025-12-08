import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { checkAllAccountsHealth } from '@/lib/services/connection-health-service';
import { refreshAccountToken } from '@/lib/services/token-refresh-service';
import { notifyConnectionLost } from '@/lib/services/notification-service';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Verify request is from Cloud Scheduler
 */
function verifyCloudSchedulerRequest(): boolean {
  const headersList = headers();
  const schedulerHeader = headersList.get('X-CloudScheduler');
  const cronHeader = headersList.get('X-Appengine-Cron');
  
  // Cloud Scheduler sends X-CloudScheduler header
  // App Engine Cron sends X-Appengine-Cron header
  return !!(schedulerHeader || cronHeader);
}

/**
 * Platforms that support token refresh
 */
const REFRESHABLE_PLATFORMS = [
  'linkedin',
  'x',
  'youtube',
  'instagram',
  'reddit',
  'tiktok',
  'pinterest',
];

/**
 * Connection health check endpoint
 * Called by Cloud Scheduler daily to validate token health
 * 
 * For unhealthy tokens, this endpoint will:
 * 1. Attempt to refresh tokens for platforms that support it
 * 2. Notify users about accounts that need reconnection
 */
export async function GET() {
  try {
    // Verify request is from Cloud Scheduler
    if (!verifyCloudSchedulerRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }
    
    console.log('Starting connection health check for all active accounts...');
    
    const result = await checkAllAccountsHealth();
    
    console.log(`Health check completed:`, {
      total: result.total,
      healthy: result.healthy,
      unhealthy: result.unhealthy,
    });
    
    // Handle unhealthy accounts
    const unhealthyAccounts = result.results.filter(r => !r.isHealthy);
    if (unhealthyAccounts.length > 0) {
      console.warn(`Found ${unhealthyAccounts.length} unhealthy accounts:`, 
        unhealthyAccounts.map(a => `${a.accountName} (${a.platform}): ${a.error || 'Unknown error'}`)
      );
      
      // Process unhealthy accounts: attempt refresh and notify
      const refreshResults = {
        attempted: 0,
        refreshed: 0,
        failed: 0,
        notified: 0,
      };
      
      for (const healthResult of unhealthyAccounts) {
        try {
          // Fetch full account details
          const accountDoc = await adminDb
            .collection('social_accounts')
            .doc(healthResult.accountId)
            .get();
          
          if (!accountDoc.exists) {
            console.warn(`Account ${healthResult.accountId} not found, skipping`);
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
          
          // Attempt token refresh for platforms that support it
          const canRefresh = REFRESHABLE_PLATFORMS.includes(account.platform) && 
                           account.refreshToken &&
                           healthResult.tokenHealthStatus !== 'needs_reconnection';
          
          if (canRefresh) {
            refreshResults.attempted++;
            console.log(`Attempting to refresh token for ${account.accountName} (${account.platform})...`);
            
            const refreshResult = await refreshAccountToken(account);
            
            if (refreshResult.success) {
              refreshResults.refreshed++;
              console.log(`✓ Successfully refreshed token for ${account.accountName} (${account.platform})`);
              
              // Re-fetch account to get updated token and re-validate
              const updatedAccountDoc = await adminDb
                .collection('social_accounts')
                .doc(account.id)
                .get();
              
              if (updatedAccountDoc.exists) {
                const updatedAccountData = updatedAccountDoc.data();
                const updatedAccount: SocialAccount = {
                  id: updatedAccountDoc.id,
                  ...updatedAccountData,
                  connectedAt: updatedAccountData?.connectedAt?.toDate(),
                  lastSyncAt: updatedAccountData?.lastSyncAt?.toDate(),
                  expiresAt: updatedAccountData?.expiresAt?.toDate(),
                  lastHealthCheckAt: updatedAccountData?.lastHealthCheckAt?.toDate(),
                } as SocialAccount;
                
                // Re-validate the refreshed token
                const { checkAccountHealth } = await import('@/lib/services/connection-health-service');
                const revalidation = await checkAccountHealth(updatedAccount);
                
                if (revalidation.isHealthy) {
                  console.log(`✓ Confirmed refreshed token is valid for ${account.accountName} (${account.platform})`);
                } else {
                  console.warn(`⚠ Refreshed token still failing validation for ${account.accountName} (${account.platform}): ${revalidation.error}`);
                }
              }
            } else {
              refreshResults.failed++;
              console.warn(`✗ Failed to refresh token for ${account.accountName} (${account.platform}): ${refreshResult.error}`);
              
              // Notify user about connection loss if refresh failed
              await notifyConnectionLost(account, refreshResult.error || 'Token validation failed');
              refreshResults.notified++;
            }
          } else {
            // Cannot refresh - notify user that reconnection is needed
            const reason = healthResult.error || 
                         (healthResult.tokenHealthStatus === 'needs_reconnection' 
                           ? 'Connection needs to be re-established' 
                           : 'Token validation failed');
            
            await notifyConnectionLost(account, reason);
            refreshResults.notified++;
            console.log(`Notified user about connection loss for ${account.accountName} (${account.platform}): ${reason}`);
          }
        } catch (error) {
          console.error(`Error processing unhealthy account ${healthResult.accountId}:`, error);
          // Continue with other accounts even if one fails
        }
      }
      
      console.log('Unhealthy accounts processing summary:', refreshResults);
      
      // Include refresh results in response
      return NextResponse.json({
        success: true,
        ...result,
        actions: {
          refreshAttempted: refreshResults.attempted,
          refreshSucceeded: refreshResults.refreshed,
          refreshFailed: refreshResults.failed,
          usersNotified: refreshResults.notified,
        },
      });
    }
    
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('Error in connection health check:', error);
    return NextResponse.json(
      {
        error: 'Failed to check connection health',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
