import { NextResponse } from 'next/server';
import { checkAllAccountsHealth } from '@/lib/services/connection-health-service';
import { refreshAccountToken, PLATFORMS_NEEDING_REFRESH_TOKEN } from '@/lib/services/token-refresh-service';
import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { captureServer } from '@/lib/server-analytics';
import { refreshTokenDeadline } from '@/lib/socials/refresh-token-ceiling';
import { deadConnectionFacts, shouldWarnAboutDeadConnection } from '@/lib/socials/reconnect-warning';
import { EVENTS } from '@/lib/events';
import { isInstagramCheckpoint } from '@/lib/platforms/common/error-parser';
import { claimCronLease, type CronLease } from '@/lib/cron-lease';
import { forEachAccount } from '@/lib/socials/for-each-account';

export const dynamic = 'force-dynamic';

/**
 * Longer than any run takes, short of the next night's run: a run that dies
 * without releasing the lease blocks only a re-run within this window.
 */
const HEALTH_CHECK_LEASE_MS = 60 * 60 * 1000;

/**
 * How long before an immovable deadline the owner is warned.
 *
 * Matches `expiringSoonThresholdDays`' 30 for the platforms this applies to
 * (TikTok, LinkedIn, Pinterest), so the badge in the UI and the email agree.
 */
const WARN_BEFORE_DEADLINE_DAYS = 30;


const adminDb = getAdminDb();

/**
 * Record how long this connection has been dead, and say whether to warn.
 *
 * Called at the two terminal branches below — refresh was impossible, or it
 * was attempted and the platform refused — which are exactly the cases where
 * the user is the only remedy left and the account will therefore be found
 * dead again tomorrow, and every night after that.
 *
 * Returns whether this run is still within the warning window. Past it the
 * account keeps being checked and keeps its `needs_reconnection` badge; it just
 * stops emitting an event that says `expiring` about a token which died months
 * ago. See `lib/socials/reconnect-warning` for why the window is counted in
 * sweeps rather than days past expiry.
 */
async function recordUnrecoverableSweep(accountId: string, previous: number | undefined): Promise<boolean> {
  const sweeps = (previous ?? 0) + 1;
  try {
    await adminDb.collection('social_accounts').doc(accountId).update({
      unrecoverableSweeps: sweeps,
    });
  } catch (error) {
    // error-reporting: log-only — the counter is a mute, not a correctness
    // guarantee. Failing to persist it costs one extra warning on a later run,
    // which the PostHog workflow's 45-day mask absorbs anyway; failing the
    // health check over it would cost the whole sweep.
    log.error('unrecoverable-sweep counter write failed', {
      job: 'health_check',
      accountId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return shouldWarnAboutDeadConnection(sweeps);
}

/**
 * The connection answered again, so the run of dead sweeps ends.
 *
 * `checkAllAccountsHealth` already does this for anything it found healthy. It
 * cannot do it here: an account that was unhealthy at sweep time and refreshed
 * successfully a moment later is only known to be alive after the refresh, and
 * without this it would keep a stale count and go quiet early the next time its
 * token genuinely died.
 */
async function clearUnrecoverableSweeps(accountId: string, previous: number | undefined): Promise<void> {
  if (!previous) return;
  try {
    await adminDb.collection('social_accounts').doc(accountId).update({
      unrecoverableSweeps: 0,
    });
  } catch (error) {
    // error-reporting: log-only — see `recordUnrecoverableSweep`.
    log.error('unrecoverable-sweep reset failed', {
      job: 'health_check',
      accountId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Most stuck posts named in one run's log; the count stays exact. */
const STUCK_NAMED_MAX = 20;

/**
 * Name the stuck posts, not only count them (#2918): a count alone
 * (`stuck_scheduled: 1`) lets neither the alert email nor the signal-scout
 * say which post or why. Ids and timing only, never the
 * post's text. Same query and index as the count, capped.
 */
async function logStuckPosts(stuck: FirebaseFirestore.Query): Promise<void> {
  const docs = (
    await stuck.select('platform', 'workspaceId', 'accountId', 'scheduledFor', 'deadLetteredAt', 'createdVia').limit(STUCK_NAMED_MAX).get()
  ).docs;
  const now = Date.now();
  log.warn('stuck scheduled posts', {
    event: 'stuck_scheduled_posts',
    job: 'health_check',
    stuck_posts: docs.map((doc) => {
      const d = doc.data();
      const at: Date | null = d.scheduledFor?.toDate?.() ?? null;
      return {
        post_id: doc.id,
        platform: d.platform ?? null,
        workspace_id: d.workspaceId ?? null,
        account_id: d.accountId ?? null,
        scheduled_for: at ? at.toISOString() : null,
        late_minutes: at ? Math.round((now - at.getTime()) / 60_000) : null,
        // The publish route stamps this when Cloud Tasks ran out of attempts;
        // without it, the dispatch never reached the route at all.
        dead_lettered: !!d.deadLetteredAt,
        created_via: d.createdVia ?? null,
      };
    }),
  });
}

/**
 * How far past its slot a post must be before it counts as stuck.
 *
 * Publishing normally happens within seconds of `scheduledFor`, so an hour is
 * generous. The point is to allow for a retry cycle (3 attempts, 10-30s
 * backoff) plus any Cloud Tasks dispatch delay without ever flagging a post
 * that is simply in flight.
 */
const STUCK_GRACE_MS = 60 * 60 * 1000;

/**
 * Posts whose slot has passed while they are still marked `scheduled`.
 *
 * This is the one query that catches every silent-drop mode at once: a 401 loop
 * on the task's OIDC verify, Cloud Run being down for the whole retry window, a
 * task that was never enqueued, or retries genuinely exhausted. None of those
 * leave any other trace — Cloud Tasks has no dead-letter queue, so an exhausted
 * task simply disappears.
 *
 * `platform != null` excludes the pre-migration seed rows. Posts that predate the
 * single-account migration carry `platform: null`;
 * they were never enqueued and never will be. Counting them would pin this
 * metric at a constant, so the `> 0` alert would fire on that floor and say
 * nothing — the live failures this query exists to surface would be
 * indistinguishable from it. The inequality also
 * drops any document missing the field, which is the same population.
 *
 * Needs the (status, platform, scheduledFor) composite index; the existing
 * (status, scheduledFor) can no longer serve it, and
 * (status, workspaceId, scheduledFor) never could because Firestore requires
 * the equality-filtered prefix.
 */
async function countStuckScheduledPosts(): Promise<number | null> {
  try {
    const cutoff = new Date(Date.now() - STUCK_GRACE_MS);
    const stuck = adminDb
      .collection('posts')
      .where('status', '==', 'scheduled')
      .where('platform', '!=', null)
      .where('scheduledFor', '<', cutoff);
    const snapshot = await stuck.count().get();
    const count = snapshot.data().count;
    if (count > 0) await logStuckPosts(stuck);
    return count;
  } catch (error) {
    // error-reporting: log-only — a health probe must not fail the health
    // check. Null is reported as "not measured" rather than as zero, which
    // would read as healthy.
    log.error('stuck-scheduled probe failed', {
      job: 'health_check',
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Platforms that support token refresh
 */
const REFRESHABLE_PLATFORMS = [
  'linkedin',
  'x',
  'youtube',
  'instagram',
  'threads',
  'tiktok',
  'pinterest',
  'bluesky',
];

/**
 * Connection health check endpoint
 * Called by Cloud Scheduler daily to validate token health
 * 
 * For unhealthy tokens, this endpoint will:
 * 1. Attempt to refresh tokens for platforms that support it
 * 2. Emit `social_account_token_expiring` for the ones only the user can fix,
 *    which is what the reconnection email triggers on. It does NOT send mail
 *    itself — this claimed to notify users for a long time while doing nothing
 *    of the kind, and the honest version is that it produces the signal while
 *    PostHog owns the delivery.
 */
export async function GET() {
  let lease: CronLease | null = null;
  try {
    // Verify request is from Cloud Scheduler
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }
    
    // One run at a time. A second call while a run is in progress (a scheduler
    // retry, a duplicate delivery, a manual run) would refresh the same
    // accounts again, emit their reconnect events again and count a second
    // unrecoverable sweep for the same night, so the week of warnings in
    // `reconnect-warning` would end early. It does nothing and says so.
    lease = await claimCronLease('health_check', HEALTH_CHECK_LEASE_MS);
    if (!lease) {
      log.info('health check skipped: a run is already in progress', {
        event: 'cron_run_skipped',
        job: 'health_check',
        reason: 'already_running',
      });
      return NextResponse.json({ success: true, skipped: 'already_running' });
    }

    log.info('health check starting', { job: 'health_check' });

    const result = await checkAllAccountsHealth();
    const stuckScheduled = await countStuckScheduledPosts();

    /**
     * One run line, emitted on every exit path.
     *
     * Deliberately WITHOUT `attempted` / `updated` / `failed` /
     * `failure_rate_pct`, which is what makes this job's numbers safe to emit.
     *
     * Those four fields mean "the job could not do its work" — that is what the
     * cron failure-rate and dead-run metrics in the infrastructure repo
     * are filtered on. For this job the equivalent numbers mean something else
     * entirely: a user's OAuth connection expired. That is normal background
     * state for a product with abandoned trial accounts, not a system fault.
     *
     * A product with abandoned trial accounts always holds some `expired` or
     * `needs_reconnection` accounts. Reporting that as a job failure rate would breach a
     * failure-rate threshold every day, and a
     * refresh-nothing run would have tripped the dead-run alert on top. An
     * alert that fires daily and cannot be acted on stops being read.
     *
     * The account numbers still ride along for dashboards and for the
     * stuck_scheduled metric; they simply do not claim to be job health.
     */
    const emitRunLine = (refreshed: number, failed: number, flagged: number) => {
      log.info('cron run completed', {
        event: 'cron_run_completed',
        job: 'health_check',
        accounts_checked: result.total,
        accounts_healthy: result.healthy,
        accounts_unhealthy: result.unhealthy,
        reconnect_refreshed: refreshed,
        reconnect_failed: failed,
        flagged_for_reconnect: flagged,
        // Backs the stuck_scheduled_posts metric. Omitted when the probe could
        // not run, so "not measured" never reads as zero.
        ...(stuckScheduled !== null ? { stuck_scheduled: stuckScheduled } : {}),
      });
    };
    
    // Handle unhealthy accounts
    const unhealthyAccounts = result.results.filter(r => !r.isHealthy);
    if (unhealthyAccounts.length > 0) {
      console.warn(`Found ${unhealthyAccounts.length} unhealthy accounts:`, 
        unhealthyAccounts.map(a => `${a.accountName} (${a.platform}) [accountId: ${a.accountId}]: ${a.error || 'Unknown error'}`)
      );
      
      // Process unhealthy accounts: attempt refresh, then flag the ones
      // the user has to reconnect themselves (surfaced via tokenHealthStatus).
      const refreshResults = {
        attempted: 0,
        refreshed: 0,
        failed: 0,
        flaggedForReconnect: 0,
      };
      
      // A few at a time, like the checks above: one by one, the refreshes and
      // their waits took as long again as checking every account.
      await forEachAccount(unhealthyAccounts, async (healthResult) => {
        try {
          // Fetch full account details
          const accountDoc = await adminDb
            .collection('social_accounts')
            .doc(healthResult.accountId)
            .get();
          
          if (!accountDoc.exists) {
            console.warn(`Account ${healthResult.accountId} not found, skipping`);
            return;
          }
          
          const accountData = accountDoc.data();
          const account: SocialAccount = {
            id: accountDoc.id,
            ...accountData,
            connectedAt: accountData?.connectedAt?.toDate(),
            lastSyncAt: accountData?.lastSyncAt?.toDate(),
            expiresAt: accountData?.expiresAt?.toDate(),
            refreshTokenExpiresAt: accountData?.refreshTokenExpiresAt?.toDate(),
            lastHealthCheckAt: accountData?.lastHealthCheckAt?.toDate(),
          } as SocialAccount;
          
          // The warning, while reconnecting is still free.
          //
          // Emitted before the refresh attempt on purpose: an account that
          // refreshes successfully a line below is NOT expiring any more, and
          // the emit is guarded on that outcome further down. What matters is
          // that the account, the owner and the days remaining are all in hand
          // here, which is why this job is the right home rather than the
          // nightly refresh cron.
          //
          // Counted from whichever runs out FIRST. On LinkedIn and Pinterest
          // `expiresAt` is the ~60-day access token and rolls forward on every
          // refresh, so on its own it would report two months of runway on the
          // day the one-year refresh token dies.
          const deadlines = [account.expiresAt, account.refreshTokenExpiresAt]
            .filter((d): d is Date => d instanceof Date)
            .map((d) => d.getTime());
          const daysLeft = deadlines.length
            ? Math.ceil((Math.min(...deadlines) - Date.now()) / 86_400_000)
            : null;

          // Attempt token refresh for platforms that support it
          // Mirrors `refreshAccountToken`'s own rule rather than restating a
          // stricter one. Requiring `account.refreshToken` here meant Instagram
          // and Threads — whose access token IS the refresh credential — could
          // never be refreshed by this job either, so there was no fallback
          // when the nightly refresh cron hit the same guard.
          const canRefresh = REFRESHABLE_PLATFORMS.includes(account.platform) &&
                           (!PLATFORMS_NEEDING_REFRESH_TOKEN.has(account.platform) || !!account.refreshToken) &&
                           healthResult.tokenHealthStatus !== 'needs_reconnection';
          
          if (canRefresh) {
            refreshResults.attempted++;
            console.log(`Attempting to refresh token for ${account.accountName} (${account.platform}) [accountId: ${account.id}]...`);
            
            const refreshResult = await refreshAccountToken(account);
            
            if (refreshResult.success) {
              refreshResults.refreshed++;
              console.log(`✓ Successfully refreshed token for ${account.accountName} (${account.platform}) [accountId: ${account.id}]`);
              
              // Use the refreshed account object directly (refresh function updates it in memory)
              // Add a small delay to ensure Firestore has committed the update
              await new Promise(resolve => setTimeout(resolve, 500));
              
              // Re-validate the refreshed token with retry logic
              // Sometimes Firestore needs a moment to propagate the update
              const { checkAccountHealth } = await import('@/lib/services/connection-health-service');
              let revalidation = await checkAccountHealth(account);
              
              // Retry validation up to 3 times if it fails (with 500ms delay between attempts)
              const maxValidationRetries = 3;
              let validationAttempt = 1;
              
              while (!revalidation.isHealthy && validationAttempt < maxValidationRetries) {
                console.log(`Re-validating token for ${account.accountName} (${account.platform}) [accountId: ${account.id}] - attempt ${validationAttempt + 1}/${maxValidationRetries}...`);
                await new Promise(resolve => setTimeout(resolve, 500));
                
                // Re-fetch from Firestore if first attempt failed (in case of propagation delay)
                if (validationAttempt === 1) {
                  const updatedAccountDoc = await adminDb
                    .collection('social_accounts')
                    .doc(account.id)
                    .get();
                  
                  if (updatedAccountDoc.exists) {
                    const updatedAccountData = updatedAccountDoc.data();
                    const updatedAccount: SocialAccount = {
                      id: updatedAccountDoc.id,
                      ...updatedAccountData,
                      connectedAt: updatedAccountData?.connectedAt?.toDate(),
                      lastSyncAt: updatedAccountData?.lastSyncAt?.toDate(),
                      expiresAt: updatedAccountData?.expiresAt?.toDate(),
                      lastHealthCheckAt: updatedAccountData?.lastHealthCheckAt?.toDate(),
                    } as SocialAccount;
                    revalidation = await checkAccountHealth(updatedAccount);
                  } else {
                    revalidation = await checkAccountHealth(account);
                  }
                } else {
                  revalidation = await checkAccountHealth(account);
                }
                
                validationAttempt++;
              }
              
              if (revalidation.isHealthy) {
                console.log(`✓ Confirmed refreshed token is valid for ${account.accountName} (${account.platform}) [accountId: ${account.id}]`);
                await clearUnrecoverableSweeps(account.id, account.unrecoverableSweeps);
              }

              // A refresh that worked and cannot move what is actually expiring.
              //
              // The two emits below fire when refreshing FAILED, which is at or
              // after death. That is the whole warning for a platform whose
              // deadline a refresh cannot move: TikTok pins `expiresAt` to its
              // 1-year refresh-token life on purpose, and LinkedIn and
              // Pinterest now carry `refreshTokenExpiresAt` for the same
              // reason. Every night for the last 30 days of that year the
              // access token refreshes perfectly, the account stays
              // `expiring_soon`, and nobody is told until the year runs out.
              //
              // This asks for that deadline directly rather than inferring it
              // from `expiring_soon` after the refresh. The inference was
              // wrong: `refreshYouTubeToken` persists a year to Firestore but
              // assigns the 1-hour access token to the in-memory account this
              // revalidates, so YouTube looked permanently expiring and a real
              // user was emailed "expires in 365 days". X writes the same
              // divergence. Platforms with no immovable deadline now cannot
              // produce this warning at all.
              //
              // The workflow's per-person-and-platform mask collapses the run
              // of nightly emits into one send.
              const deadline = refreshTokenDeadline(account);
              const deadlineDays = deadline
                ? Math.ceil((deadline.getTime() - Date.now()) / 86_400_000)
                : null;
              if (deadlineDays !== null && deadlineDays <= WARN_BEFORE_DEADLINE_DAYS) {
                await captureServer(account.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING, {
                  platform: account.platform,
                  account_id: account.id,
                  account_name: account.accountName ?? null,
                  workspace_id: account.workspaceId ?? null,
                  // The deadline's own countdown, not `daysLeft`. They differ:
                  // `daysLeft` reads `expiresAt`, which on LinkedIn and
                  // Pinterest is the access token and is 60 days out on the day
                  // the year runs out.
                  days_left: deadlineDays,
                  health: revalidation.tokenHealthStatus,
                  refresh_possible: true,
                });
              }

              if (!revalidation.isHealthy) {
                console.warn(`⚠ Refreshed token still failing validation for ${account.accountName} (${account.platform}) [accountId: ${account.id}]: ${revalidation.error}`);
              }
            } else {
              refreshResults.failed++;
              console.warn(`✗ Failed to refresh token for ${account.accountName} (${account.platform}) [accountId: ${account.id}]: ${refreshResult.error}`);
              
              refreshResults.flaggedForReconnect++;

              // The user is the only remedy left, so tell them — for the first
              // week, and then stop. The count still rises after that and the
              // account is still checked; only the event goes quiet.
              const warn = await recordUnrecoverableSweep(account.id, account.unrecoverableSweeps);

              // One event per account per run while the warning is live; a PostHog
              // workflow does the deduping and the sending, which is where lifecycle
              // email already lives here.
              // Not dead: Instagram wants its owner to clear a notice, and the
              // refresh service left the account publishable. The email says
              // that instead of "has expired, reconnect".
              const checkpoint = account.platform === 'instagram' && isInstagramCheckpoint(refreshResult.error || '');
              if (warn) await captureServer(account.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING, {
                platform: account.platform,
                account_id: account.id,
                account_name: account.accountName ?? null,
                workspace_id: account.workspaceId ?? null,
                // The platform refused the refresh, so the connection is dead
                // now whatever `expiresAt` says. See `deadConnectionFacts`.
                ...deadConnectionFacts(daysLeft, healthResult.tokenHealthStatus, true),
                instagram_checkpoint: checkpoint,
                // Whether a refresh was even possible. False means reconnecting is the
                // only remedy — Instagram past its 60 days is the canonical case.
                //
                // FALSE here, deliberately. This is the branch where a refresh WAS
                // attempted and the platform refused it, so reconnecting is the only
                // remedy left — which is what the line above says and what the
                // `flaggedForReconnect++` two lines up already recorded. `true` here
                // would label exactly the case the comment names, an Instagram
                // account long past expiry, as `refresh_possible: true`. The
                // property exists so something CAN branch on it, and anything that
                // did would then be wrong.
                refresh_possible: false,
              });
            }
          } else {
            // Cannot refresh - notify user that reconnection is needed
            const reason = healthResult.error || 
                         (healthResult.tokenHealthStatus === 'needs_reconnection' 
                           ? 'Connection needs to be re-established' 
                           : 'Token validation failed');
            
            refreshResults.flaggedForReconnect++;

            // The user is the only remedy left, so tell them — for the first
            // week, and then stop. Without the stop, this branch kept emitting
            // for tokens dead for months.
            const warn = await recordUnrecoverableSweep(account.id, account.unrecoverableSweeps);

            // One event per account per run while the warning is live; a PostHog
            // workflow does the deduping and the sending, which is where lifecycle
            // email already lives here.
            if (warn) await captureServer(account.ownerId, EVENTS.SOCIAL_ACCOUNT_TOKEN_EXPIRING, {
              platform: account.platform,
              account_id: account.id,
              account_name: account.accountName ?? null,
              workspace_id: account.workspaceId ?? null,
              // Dead only if the platform rejected the token. A token that still
              // validates but cannot be renewed keeps its real countdown.
              ...deadConnectionFacts(daysLeft, healthResult.tokenHealthStatus, !!healthResult.error),
              // Whether a refresh was even possible. False means reconnecting is the
              // only remedy — Instagram past its 60 days is the canonical case.
              refresh_possible: false,
            });
            // The count rides on the run line below and feeds the failure-rate
            // metric. The user is reached through the event above, not here:
            // `social_account_token_expiring` is what a PostHog workflow
            // triggers on, which is where lifecycle email already lives.
            log.warn('account needs reconnection', {
              job: 'health_check',
              accountId: account.id,
              platform: account.platform,
              reason,
            });
          }
        } catch (error) {
          // The account id is a property, not part of the scope: interpolating
          // it would give every account its own issue fingerprint and scatter
          // one recurring bug across one issue per account.
          await reportServerError(error, 'cron.health_check.account', {
            accountId: healthResult.accountId,
          });
          // Continue with other accounts even if one fails
        }
      });
      
      emitRunLine(refreshResults.refreshed, refreshResults.failed, refreshResults.flaggedForReconnect);

      // Include refresh results in response
      return NextResponse.json({
        success: true,
        ...result,
        actions: {
          refreshAttempted: refreshResults.attempted,
          refreshSucceeded: refreshResults.refreshed,
          refreshFailed: refreshResults.failed,
          flaggedForReconnect: refreshResults.flaggedForReconnect,
        },
      });
    }
    
    // Every account healthy: nothing attempted, nothing failed.
    emitRunLine(0, 0, 0);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    await reportServerError(error, 'cron.health_check');
    return NextResponse.json(
      {
        error: 'Failed to check connection health',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  } finally {
    try {
      await lease?.release();
    } catch (releaseError) {
      // error-reporting: log-only — the lease expires on its own within
      // HEALTH_CHECK_LEASE_MS, so a failed release only delays a manual re-run;
      // the run's own outcome is what this route reports.
      log.warn('health check lease release failed', {
        job: 'health_check',
        error: releaseError instanceof Error ? releaseError.message : String(releaseError),
      });
    }
  }
}
