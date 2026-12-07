import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { notifyFixedReports } from '@/lib/issue-tracker/fixed-reports';

export const dynamic = 'force-dynamic';

/**
 * AI-report fix sweep. Called by Cloud Scheduler every three hours.
 *
 * For every MCP `report_issue` filed in the private tracker whose reporter has
 * not heard back yet: once its issue is closed as fixed and the closing pull
 * request is in a `prd-*` release, the reporter gets one `issue_report_fixed`
 * (the "it's fixed" email). See `src/lib/issue-tracker/fixed-reports.ts`.
 * Without the tracker token it does nothing.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json({ error: 'Unauthorized - must be called from Cloud Scheduler' }, { status: 401 });
    }

    const result = await notifyFixedReports();

    // Without `attempted` / `updated` / `failed`, like connect-sweep: a run
    // with nothing fixed yet is healthy, not dead.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'issue_report_fixes',
      reports_pending: result.pending,
      issues_checked: result.issuesChecked,
      reporters_notified: result.notified,
      resolved_without_email: result.resolvedWithoutEmail,
      skipped: result.skipped ?? null,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    await reportServerError(error, 'cron.issue_report_fixes');
    return NextResponse.json({ error: 'Failed to check fixed reports' }, { status: 500 });
  }
}
