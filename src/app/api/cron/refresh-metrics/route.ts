import { NextRequest, NextResponse } from 'next/server';
import { fetchAllPostMetrics } from '@/lib/services/metrics-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';

/** `platform:status` buckets that mean a permission not granted yet, not a fault. */
const PERMISSION_PENDING_BUCKETS = new Set(['threads:403', 'instagram:400']);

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
    // Only the 6-hourly job calls this in production, at 0-30 days. The lower
    // bound is here for a deliberate one-off operator sweep; there is no
    // recurring long-tail schedule, and `fetchAllPostMetrics` explains at
    // length why adding one would make the daily series worse, not richer.
    // (The 0-30 run also keeps never-measured Instagram/Threads posts up to 90
    // days old; that is inside `fetchAllPostMetrics`, not a second schedule.)
    const minAgeDays = parseInt(searchParams.get('minAgeDays') || '0', 10);
    const band = Number.isFinite(minAgeDays) && minAgeDays > 0 ? minAgeDays : 0;

    log.info('metrics refresh starting', {
      job: 'metrics_refresh',
      max_age_days: maxAgeDays,
      min_age_days: band,
    });

    const result = await fetchAllPostMetrics(maxAgeDays, band);

    const attempted = result.updated + result.failed;
    const degraded = result.errors.length;

    // Bucket failures by platform + HTTP status so a report can tell OUR bug
    // apart from a platform being unreachable. This matters more than it looks:
    // `$exception` issues in this project feed PostHog's automated repair loop,
    // which opens pull requests. Without evidence in the properties, a run that
    // failed entirely because LinkedIn returned 429 looks identical to one that
    // failed because we shipped a broken query, and the agent cannot decline
    // the first case. No post ids — buckets only, so the shape stays bounded.
    const errorBuckets: Record<string, number> = {};
    for (const e of result.errors) {
      // Any "(NNN)" in the message. Only `MetricsUnavailableError` produced the
      // "unavailable (NNN)" form this used to require; every other fetcher
      // throws "<Platform> API error (NNN)", so nearly every failure landed in
      // `:other` and `likely_platform_fault` could never be true.
      const status = /\((\d{3})\)/.exec(e.error)?.[1];
      const key = `${e.platform}:${status ?? 'other'}`;
      errorBuckets[key] = (errorBuckets[key] ?? 0) + 1;
    }
    // Every failure was an HTTP fault from the platform, so there is very
    // likely nothing in this repo to change.
    const transportFailures = Object.entries(errorBuckets)
      .filter(([key]) => /:[45]\d{2}$/.test(key))
      .reduce((n, [, count]) => n + count, 0);
    const likelyPlatformFault = degraded > 0 && transportFailures === degraded;

    //
    // Remove the two buckets when the permissions are granted; from then on
    // a 403 here is real again.
    const permissionPending = Object.entries(errorBuckets)
      .filter(([key]) => PERMISSION_PENDING_BUCKETS.has(key))
      .reduce((n, [, count]) => n + count, 0);
    const ratedAttempts = attempted - permissionPending;
    const ratedFailures = result.failed - permissionPending;

    // The countable outcome, every run. Platform 429s and expired tokens are
    // real-world events to measure on a dashboard, not lines of our code to
    // change. Without this a run is indistinguishable from a run that did
    // nothing: the handler returns 200 on every path by design, so Cloud
    // Scheduler sees success whatever happened inside.
    //
    // `event` is the discriminator the log-based metrics filter on — see
    // terraform/app/logging_metrics.tf. Keep it in step with them.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'metrics_refresh',
      // The age band this run covered. Normally `0-30d`; anything else is an
      // operator sweep, and the alert on `updated == 0` should be read
      // differently for it — an old-URN failure is a platform retention limit,
      // not a broken cron.
      band: band > 0 ? `${band}-${maxAgeDays}d` : `0-${maxAgeDays}d`,
      matched: result.total,
      not_due: result.notDue,
      // Of `matched`, posts older than the window kept only because a field
      // was never measured (UNMEASURED_MAX_AGE_DAYS).
      unmeasured_tail: result.unmeasuredTail,
      attempted,
      updated: result.updated,
      failed: result.failed,
      skipped: result.skipped,
      truncated: result.truncated,
      // Why posts were skipped. `no_active_bound_account` freezes a post's
      // metrics for the rest of its window without any error.
      skip_reasons: result.skipReasons,
      // Reads counted as `updated` that could not establish some fields,
      // keyed platform:reason (`instagram:insights_403`, `x:not_found`).
      unreadable_reads: Object.values(result.unreadable).reduce((n, c) => n + c, 0),
      unreadable_buckets: result.unreadable,
      error_count: degraded,
      error_buckets: errorBuckets,
      permission_pending: permissionPending,
      likely_platform_fault: likelyPlatformFault,
      // Computed here rather than by dividing two metrics in the alert, which
      // would need a PromQL condition. Omitted entirely when nothing was due,
      // so an idle tick contributes no point instead of a 0 that drags the
      // mean down and masks a real failure rate.
      // Over the attempts that could have succeeded: see `permissionPending`.
      ...(ratedAttempts > 0
        ? { failure_rate_pct: Math.round((Math.max(ratedFailures, 0) / ratedAttempts) * 1000) / 10 }
        : {}),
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
        {
          attempted,
          failed: result.failed,
          matched: result.total,
          error_buckets: errorBuckets,
          likely_platform_fault: likelyPlatformFault,
        },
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
