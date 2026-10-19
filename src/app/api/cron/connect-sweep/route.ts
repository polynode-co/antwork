import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sweepAbandonedConnectAttempts } from '@/lib/socials/connect-attempts';

export const dynamic = 'force-dynamic';

/**
 * Abandoned-connect sweep. Called by Cloud Scheduler every 15 minutes.
 *
 * Turns every `social_connect_attempts` document still `open` or `picker` 30
 * minutes after it started into `social_connect_abandoned`
 * (`detected_by: 'server_sweep'`). The browser can only see an abandon in the
 * tab that started it; this sees every surface. See `connect-attempts.ts`.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const result = await sweepAbandonedConnectAttempts();

    // Deliberately WITHOUT `attempted` / `updated` / `failed`: those are what
    // the cron failure-rate and dead-run metrics filter on, and a run that
    // finds nothing abandoned is healthy, not dead. See refresh-tokens.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'connect_sweep',
      attempts_swept: result.attemptsSwept,
      batch_full: result.batchFull,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    await reportServerError(error, 'cron.connect_sweep');
    return NextResponse.json(
      {
        error: 'Failed to sweep connect attempts',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
