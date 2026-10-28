import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sendMonthlyClientReports } from '@/lib/client-links/report-email';

export const dynamic = 'force-dynamic';

/**
 * The monthly client reports (Agency): on the 1st, last month's report to
 * every client link with the `report` scope and an email. Called by Cloud
 * Scheduler (`client_reports` in terraform/app/cloud_scheduler.tf) with an
 * OIDC token. See `lib/client-links/report-email.ts`; a retried run sends
 * nothing twice.
 *
 * Every run logs `cron_run_completed` (job `client_reports`), so the
 * dead-run and failure-rate alerts read it like every other job; a run that
 * had reports due and sent none is also the `cron.client_reports.no_progress`
 * exception.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const run = await sendMonthlyClientReports();

    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'client_reports',
      month: run.month,
      attempted: run.attempted,
      updated: run.sent,
      failed: run.failed,
      already_sent: run.alreadySent,
      skipped_empty: run.skippedEmpty,
    });

    if (run.attempted > 0 && run.sent === 0) {
      await reportServerError(new Error('No client report email went out'), 'cron.client_reports.no_progress', {
        attempted: run.attempted,
        failed: run.failed,
      });
    }

    return NextResponse.json({ success: true, ...run });
  } catch (error) {
    await reportServerError(error, 'cron.client_reports');
    return NextResponse.json(
      {
        error: 'Failed to send the client reports',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
