import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service';

export const dynamic = 'force-dynamic';

/**
 * Verify request is from Cloud Scheduler
 */
function verifyCloudSchedulerRequest(): boolean {
  const headersList = headers();
  const schedulerHeader = headersList.get('X-CloudScheduler');
  const cronHeader = headersList.get('X-Appengine-Cron');
  return !!(schedulerHeader || cronHeader);
}

/**
 * Background metrics refresh endpoint.
 * Called by Cloud Scheduler every 6 hours to fetch engagement metrics
 * for recently published posts.
 */
export async function GET(request: NextRequest) {
  try {
    if (!verifyCloudSchedulerRequest()) {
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
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('Error in metrics refresh:', error);
    return NextResponse.json(
      {
        error: 'Failed to refresh metrics',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
