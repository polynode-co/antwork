import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle';
import { postHogApi, syncLifecycleEmails } from '@/lib/emails/posthog-sync';
import { log } from '@/lib/log';

export const dynamic = 'force-dynamic';

/**
 * Nightly: does every lifecycle email PostHog sends still match this revision?
 *
 * The prd deploy pushes the repo's copy into each workflow step, so a mismatch
 * here means someone edited an email in PostHog's editor since (or a push
 * failed). This only reads; the fix is the next deploy, or
 * `node scripts/sync-posthog-email-templates.mjs --apply`.
 *
 * Each mismatch is a `lifecycle_email_drift` warning, which
 * `google_logging_metric.lifecycle_email_drift` counts and an alert policy
 * emails on. A missing key is a skip, not a failure: the key is only mounted
 * once `posthog_email_sync_enabled` is on (see terraform/app/run.tf).
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const key = process.env.POSTHOG_WORKFLOWS_API_KEY;
    if (!key) {
      log.info('lifecycle email drift check skipped: no key', { job: 'posthog_email_drift' });
      return NextResponse.json({ skipped: true });
    }

    const api = postHogApi({
      host: process.env.POSTHOG_WORKFLOWS_HOST || 'https://eu.posthog.com',
      projectId: process.env.POSTHOG_WORKFLOWS_PROJECT_ID || '',
      key,
    });
    const results = await syncLifecycleEmails(LIFECYCLE_EMAILS, api, { apply: false });

    const drifted = results.filter((r) => ['drifted', 'library_only', 'error'].includes(r.status));
    for (const r of drifted) {
      log.warn('lifecycle email out of sync with the repo', {
        job: 'posthog_email_drift',
        event: 'lifecycle_email_drift',
        email: r.key,
        status: r.status,
        problems: r.problems.join('; '),
      });
    }

    log.info('lifecycle email drift check finished', {
      job: 'posthog_email_drift',
      event: 'cron_run_completed',
      checked: results.length,
      drifted: drifted.length,
    });

    return NextResponse.json({ success: true, results });
  } catch (error) {
    return serverErrorResponse(error, 'api.cron.posthog_email_drift');
  }
}
