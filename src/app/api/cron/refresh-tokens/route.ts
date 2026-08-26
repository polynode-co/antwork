import { NextRequest, NextResponse } from 'next/server';
import { refreshExpiringTokens } from '@/lib/services/token-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';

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
    
    log.info('token refresh starting', { job: 'token_refresh', days_ahead: daysAhead });
    
    const result = await refreshExpiringTokens(daysAhead);
    
    // This job had no outcome telemetry at all, so a run where every refresh
    // failed returned 200 and emitted nothing. Its own catch block names the
    // consequence: a silent failure here quietly expires users' social
    // connections, and the symptom surfaces days later as posts failing to
    // publish.
    //
    // `attempted`/`updated`/`failed` are named to match metrics_refresh so the
    // existing log-based metrics in the infrastructure repo pick this job up with no
    // Terraform change — they filter on the event and label by `job`.
    const attempted = result.refreshed + result.failed;
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'token_refresh',
      matched: result.total,
      attempted,
      updated: result.refreshed,
      failed: result.failed,
      skipped: result.skipped,
      ...(attempted > 0
        ? { failure_rate_pct: Math.round((result.failed / attempted) * 1000) / 10 }
        : {}),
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
