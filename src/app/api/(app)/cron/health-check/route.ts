import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { checkAllAccountsHealth } from '@/lib/services/connection-health-service';

export const dynamic = 'force-dynamic';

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
 * Connection health check endpoint
 * Called by Cloud Scheduler daily to validate token health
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
    
    // Log unhealthy accounts
    const unhealthyAccounts = result.results.filter(r => !r.isHealthy);
    if (unhealthyAccounts.length > 0) {
      console.warn(`Found ${unhealthyAccounts.length} unhealthy accounts:`, 
        unhealthyAccounts.map(a => `${a.accountName} (${a.platform}): ${a.error || 'Unknown error'}`)
      );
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
