import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { checkAndNotifyExpiringTokens } from '@/lib/services/notification-service';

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
 * Notification endpoint for expiring tokens
 * Called by Cloud Scheduler daily to notify users about expiring connections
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
    
    console.log('Starting expiring token notifications...');
    
    const result = await checkAndNotifyExpiringTokens();
    
    console.log(`Notification check completed:`, {
      notified: result.notified,
      totalAccounts: result.results.length,
    });
    
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('Error in expiring token notifications:', error);
    return NextResponse.json(
      {
        error: 'Failed to check expiring tokens',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
