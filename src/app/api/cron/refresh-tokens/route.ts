import { NextRequest, NextResponse } from 'next/server';
import { refreshExpiringTokens } from '@/lib/services/token-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';

export const dynamic = 'force-dynamic';

/**
 * Background token refresh endpoint
 * Called by Cloud Scheduler daily to proactively refresh expiring tokens
 */
export async function GET(request: NextRequest) {
  try {
    // Verify request is from Cloud Scheduler
    if (!(await verifyCloudSchedulerRequest())) {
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
    // Reported, not just logged: a silent failure here quietly expires users'
    // social connections, and the symptom only surfaces later as posts failing
    // to publish — by which point the cause is days back in Cloud Logging.
    await reportServerError(error, 'cron.refresh_tokens');
    return NextResponse.json(
      {
        error: 'Failed to refresh tokens',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
