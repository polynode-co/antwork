import { NextRequest, NextResponse } from 'next/server';
import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';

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

    console.log(`Metrics refresh completed:`, {
      total: result.total,
      notDue: result.notDue,
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
      truncated: result.truncated,
    });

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
