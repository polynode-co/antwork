import { NextRequest, NextResponse } from 'next/server';
import { refreshExpiringTokens } from '@/lib/services/token-refresh-service';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { claimCronLease } from '@/lib/cron-lease';
import { stampRevokedChannels } from '@/lib/youtube-data/sweep';

export const dynamic = 'force-dynamic';

const TOKEN_REFRESH_JOB = 'token_refresh';
/**
 * Longer than any run takes, short of the next night's run: a run that dies
 * without releasing the lease blocks only a re-run within this window.
 */
const TOKEN_REFRESH_LEASE_MS = 60 * 60 * 1000;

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
    
    // One run at a time. A second call while a run is in progress (a
    // scheduler retry, a duplicate delivery, a manual run) would refresh the
    // same accounts again, and a network that rotates refresh tokens refuses
    // the slower of the two calls, marking a working connection as needing
    // reconnection. The second call does nothing and says so.
    const lease = await claimCronLease(TOKEN_REFRESH_JOB, TOKEN_REFRESH_LEASE_MS);
    if (!lease) {
      log.info('token refresh skipped: a run is already in progress', {
        event: 'cron_run_skipped',
        job: 'token_refresh',
        reason: 'already_running',
      });
      return NextResponse.json({ success: true, skipped: 'already_running' });
    }

    log.info('token refresh starting', { job: 'token_refresh', days_ahead: daysAhead });

    let result: Awaited<ReturnType<typeof refreshExpiringTokens>>;
    try {
      result = await refreshExpiringTokens(daysAhead);
    } finally {
      try {
        await lease.release();
      } catch (releaseError) {
        // error-reporting: log-only — the lease expires on its own within
        // TOKEN_REFRESH_LEASE_MS, so a failed release only delays a manual
        // re-run; the run's own outcome is what this route reports.
        log.warn('token refresh lease release failed', {
          job: 'token_refresh',
          error: releaseError instanceof Error ? releaseError.message : String(releaseError),
        });
      }
    }

    // The YouTube channels the refresh above does not reach, asked whether
    // Google still honours them. Never fails the refresh it rides on.
    try {
      const stamped = await stampRevokedChannels();
      if (stamped > 0) log.info('revoked youtube channels found', { job: 'youtube_deletion', stamped });
    } catch (error) {
      await reportServerError(error, 'youtube_deletion.find_revoked');
    }

    // One event per connection that died, so the thing the counters below
    // cannot express — WHICH users lost WHICH platform — is countable and
    // segmentable. The aggregate `tokens_failed` alone is not acted on,
    // because a number in a log line has no owner.
    //
    // Sequential rather than Promise.all: this runs nightly, and `captureServer` flushes per
    // call, so concurrency buys
    // nothing worth the burst.
    for (const r of result.results) {
      if (r.success) continue;
      await captureServer(r.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRED, {
        platform: r.platform,
        account_id: r.accountId,
        // The provider's own words, which is what says whether this is
        // recoverable by reconnecting or something we broke.
        reason: r.error ?? null,
      });
    }
    
    // This job had no outcome telemetry at all, so a run where every refresh
    // failed returned 200 and emitted nothing. Its own catch block names the
    // consequence: a silent failure here quietly expires users' social
    // connections, and the symptom surfaces days later as posts failing to
    // publish.
    //
    // `attempted`/`updated`/`failed` are named to match metrics_refresh so the
    // existing log-based metrics in the infrastructure repo pick this job up with no
    // Terraform change — they filter on the event and label by `job`.
    // Deliberately WITHOUT `attempted` / `updated` / `failed` /
    // `failure_rate_pct`. Those four are what the cron failure-rate and
    // dead-run metrics filter on, and they mean "the job could not do its
    // work". A refresh that fails because the user revoked the app is not that
    // — expired accounts are normal at any time, so this job would
    // have reported a breaching failure rate every day and tripped the dead-run
    // alert whenever nothing was refreshable.
    //
    // The numbers still ride along under names that do not claim to be job
    // health. A genuine failure of this job throws, and the catch below reports
    // it.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'token_refresh',
      tokens_examined: result.total,
      tokens_refreshed: result.refreshed,
      tokens_failed: result.failed,
      tokens_skipped: result.skipped,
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
