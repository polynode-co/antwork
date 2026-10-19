import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sweepProTrials } from '@/lib/billing/pro-trial-sweep';

export const dynamic = 'force-dynamic';

/**
 * The daily Pro-trial sweep (Free/Pro plans): the day-10 notice and the
 * day-14 move to Free. Called by Cloud Scheduler. See `pro-trial-sweep.ts`.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const result = await sweepProTrials();

    // No `attempted` / `updated` / `failed`: a day with no trial ending is a
    // healthy run, not a dead one. See connect-sweep.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'pro_trial_sweep',
      trials_ending: result.ending,
      trials_ended: result.ended,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    await reportServerError(error, 'cron.pro_trial_sweep');
    return NextResponse.json(
      {
        error: 'Failed to sweep Pro trials',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
