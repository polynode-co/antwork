import { NextRequest, NextResponse } from 'next/server';
import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { captureSystemEvent } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

/**
 * Background metrics refresh endpoint.
 * Called by Cloud Scheduler every 6 hours to fetch engagement metrics
 * for recently published posts.
 */
export async function GET(request: NextRequest) {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const maxAgeDays = parseInt(searchParams.get('maxAgeDays') || '30', 10);

    console.log(`Starting metrics refresh for posts published within ${maxAgeDays} days...`);

    const result = await fetchAllPostMetrics(maxAgeDays);

    const attempted = result.updated + result.failed;
    const degraded = result.errors.length;

    console.log(`Metrics refresh completed:`, {
      total: result.total,
      notDue: result.notDue,
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
      truncated: result.truncated,
    });

    // Countable outcome, every run. Platform 429s and expired tokens are
    // real-world events to measure on a dashboard, not lines of our code to
    // change — so they belong here rather than in the exception tier. Without
    // this, a run is indistinguishable from a run that did nothing: the handler
    // returns 200 on every path by design, so Cloud Scheduler sees success
    // whatever happened inside.
    await captureSystemEvent('metrics_refresh', EVENTS.CRON_RUN_COMPLETED, {
      matched: result.total,
      not_due: result.notDue,
      attempted,
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
      truncated: result.truncated,
      error_count: degraded,
    });

    // The exception tier, and only for the shape that means our code is broken:
    // the job had work to do and completed none of it. A handful of failures
    // among successes is the platform being flaky and is already counted above.
    //
    // The fingerprint is deliberately constant — no post id, no platform, no
    // message — so recurrences accumulate on one issue instead of filing a new
    // one per run.
    if (attempted > 0 && result.updated === 0) {
      await reportServerError(
        new Error(`Metrics refresh updated 0 of ${attempted} attempted posts`),
        'cron.metrics_refresh.no_progress',
        { attempted, failed: result.failed, matched: result.total },
      );
    }

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.cron.refresh_metrics', {
      body: {
        error: 'Failed to refresh metrics',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
