import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { refreshExpiringTokens } from '@/lib/services/token-refresh-service';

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
 * Background token refresh endpoint
 * Called by Cloud Scheduler daily to proactively refresh expiring tokens
 */
export async function GET(request: NextRequest) {
  try {
    // Verify request is from Cloud Scheduler
    if (!verifyCloudSchedulerRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }
    
    const searchParams = request.nextUrl.searchParams;
    const daysAhead = parseInt(searchParams.get('daysAhead') || '7', 10);
    
    console.log(`Starting background token refresh for tokens expiring within ${daysAhead} days...`);
    
    const result = await refreshExpiringTokens(daysAhead);
    
    console.log(`Token refresh completed:`, {
      total: result.total,
      refreshed: result.refreshed,
      failed: result.failed,
      skipped: result.skipped,
    });
    
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('Error in background token refresh:', error);
    return NextResponse.json(
      {
        error: 'Failed to refresh tokens',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
