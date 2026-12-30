import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sweepAbandonedConnectAttempts } from '@/lib/socials/connect-attempts';
import { sweepWaitingDrafts } from '@/lib/emails/waiting-drafts';
import { sweepYouTubeDeletions } from '@/lib/youtube-data/sweep';
import { sweepYouTubeUploads } from '@/lib/youtube-uploads/sweep';
import { sweepYouTubeEmails } from '@/lib/youtube-uploads/notify';

export const dynamic = 'force-dynamic';

/** Never fails the sweep it rides on: without a count, the email does not mention drafts. */
async function countWaitingDraftsForEmail(): Promise<void> {
  try {
    const run = await sweepWaitingDrafts();
    log.info('waiting drafts counted', { job: 'waiting_drafts', quiet: run.quiet, with_drafts: run.withDrafts });
  } catch (error) {
    await reportServerError(error, 'cron.waiting_drafts');
  }
}

/** Reports its own failed channels; this catch is for a run that could not start. */
async function deleteDueYouTubeData(): Promise<void> {
  try {
    await sweepYouTubeDeletions();
  } catch (error) {
    await reportServerError(error, 'cron.youtube_deletion');
  }
}

/** The same: failed uploads are reported by the sweep itself. */
async function settleYouTubeUploads(): Promise<void> {
  try {
    await sweepYouTubeUploads();
  } catch (error) {
    await reportServerError(error, 'cron.youtube_uploads');
  }
}

/** The same: an email that did not go is reported by the sweep itself. */
async function sendYouTubeEmails(): Promise<void> {
  try {
    await sweepYouTubeEmails();
  } catch (error) {
    await reportServerError(error, 'cron.youtube_emails');
  }
}

/**
 * Abandoned-connect sweep.Called by Cloud Scheduler every 15 minutes.
 *
 * Turns every `social_connect_attempts` document still `open` or `picker` 30
 * minutes after it started into `social_connect_abandoned`
 * (`detected_by: 'server_sweep'`). The browser can only see an abandon in the
 * tab that started it; this sees every surface. See `connect-attempts.ts`.
 *
 * The drafts count for the "went quiet" email rides here too, because it has
 * to be minutes old when the email sends. See `emails/waiting-drafts.ts`.
 *
 * So does the deletion of YouTube data that is due, for its frequent retries.
 * See `youtube-data/sweep.ts`. And the clean-up of YouTube uploads
 * (`youtube-uploads/sweep.ts`), and the YouTube page's reminder and daily
 * summary emails (`youtube-uploads/notify.ts`).
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    await countWaitingDraftsForEmail();
    await deleteDueYouTubeData();
    await settleYouTubeUploads();
    await sendYouTubeEmails();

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
