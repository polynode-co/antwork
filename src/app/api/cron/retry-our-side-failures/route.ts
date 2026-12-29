import { NextResponse } from 'next/server';
import { FieldValue, Timestamp, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import {
  MAX_OUR_SIDE_RETRY_WINDOW_MS,
  YOUTUBE_QUOTA_RETRY_WINDOW_MS,
  heldGaveUpFields,
  withinOurSideWindow,
  type OurSideFailureKind,
} from '@/lib/posts/our-side-failure';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import { dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import type { PlatformError } from '@/types/database';
import { UNPAID_RELEASE_DELAY_MS, releaseOrder, workspaceHasPaidPlan, youtubeAllowanceGaveUp } from '@/lib/posts/youtube-upload-allowance';
import { mintDueDeferredTasks, type DeferredMintRun } from '@/lib/posts/deferred-tasks';
import { markMissedRoutineRuns } from '@/lib/routines/routines';
import { runRecurrences, type RecurrenceRun } from '@/lib/posts/recurrence/run';
import { emitPostEvent } from '@/lib/webhooks/emit';

export const dynamic = 'force-dynamic';

/** Posts requeued per run. An outage fails every X post; this keeps one run inside its deadline. */
const BATCH = 50;

/** Slots followed per post before it waits for the next run. Each hop is at least `MIN_GAP_MS` later. */
const MAX_SLOT_HOPS = 12;

/**
 * Retry posts that failed on our side, mint the Cloud Tasks of posts
 * scheduled further out than Cloud Tasks accepts (`mintDueDeferredTasks`),
 * and record routine runs that never came (`markMissedRoutineRuns`).
 * Called by Cloud Scheduler hourly.
 *
 * A post the publish route marked `ourSideFailure` (`isRecoverableOnOurSide`,
 * e.g. our X app's spend cap) did nothing wrong and its account is
 * fine; it fails only until we fix our side. So instead of asking every owner
 * to come back and press Retry, it is requeued here, the same transition as
 * that button (`requeueFailedPost`), until it publishes or
 * its window has passed since its first such failure (`withinOurSideWindow`).
 * While the cause stands each retry fails again at once, which X does not bill.
 * A post with `retryAfter` (a YouTube upload waiting on our project's daily
 * allowance, #3065, or held for its paid reserve, #3493) is left alone until
 * then, and paid workspaces' uploads are released first (`releaseOrder`).
 * A LinkedIn post refused for the member's daily share limit is held the
 * same way and sent once, 24 hours after the refusal (#3628).
 * The plan's post limit never refuses these retries (`exemptFromPlanQuota`,
 * #3605); a refusal that does come is recorded on the post
 * (`recordRefusedRetry`).
 *
 * Reads only marked posts (single-field index on `ourSideFailure.firstAt`), so
 * a normal hour costs one empty query.
 */
/**
 * Requeue one post, moving it to the account's next free slot when the burst
 * guard refuses "now".
 *
 * An outage fails every post an account had queued, so their retries all land
 * on the same minute and the burst guard refuses every one after the first,
 * so a plain requeue sends one post per account and skips the rest. The
 * refusal names the earliest slot that
 * keeps the account's posts `MIN_GAP_MS` apart; posts are taken oldest first and
 * each commit is visible to the next guard check, so an account's backlog goes
 * out spaced. Any other refusal (daily cap, plan limit, duplicate) propagates.
 *
 * The named slot is only free of the posts the guard read, which stop 30
 * minutes after the time asked for, so it can land on a post booked further
 * out. Each refusal reads the
 * window around the new time, so following it a few hops finds a real gap.
 */
async function requeueSpaced(doc: QueryDocumentSnapshot, workspaceId: string, notBefore?: Date) {
  let at: Date | undefined = notBefore;
  for (let hop = 0; ; hop++) {
    try {
      await requeueFailedPost(doc, workspaceId, 'internal_retry', 'internal_retry', at);
      return;
    } catch (error) {
      // error-reporting: log-only — rethrown unless it is the burst guard, and
      // the caller logs what it skips.
      if (!isPostingGuardRefusal(error) || error.code !== 'posting_too_close' || !error.nextAvailableAt) throw error;
      if (hop >= MAX_SLOT_HOPS) throw error;
      at = error.nextAvailableAt;
    }
  }
}

/** How long a post whose retry was refused for now waits: just under the cron's hour, so the next run takes it. */
const RETRY_AGAIN_MS = 55 * 60 * 1000;

type OurSideMark = { firstAt?: Timestamp; kind?: OurSideFailureKind; retryAfter?: Timestamp };

/** What a post says once Antwork stops retrying it, in place of the hold it was waiting on. */
function retryRefusedError(error: unknown): PlatformError {
  const why = isPostingGuardRefusal(error) ? postingGuardMessage(error) : isDailyCapRefusal(error) ? dailyCapMessage(error) : null;
  return {
    status: 'failed',
    errorMessage: 'Antwork held this post on its side, then could not send it again on its own.',
    actionableAdvice: `${why ? `${why} ` : ''}Schedule it again, and Antwork sends it then.`,
  };
}

/**
 * Record on the post that the cron's retry was refused, so no surface reads
 * it as waiting for a time that has passed (#3605).
 *
 * A refusal that lasts (a duplicate, the X allowance: every run would hear it
 * again) ends the retries, and the post says why it did not go out. One that
 * passes (the burst guard past its hops, the daily cap) or an error that is
 * not a refusal leaves the post waiting: a post that shows when it goes out
 * (`retryAfter`, a YouTube upload) moves to the next run, or, when that falls
 * past its window, says why it stopped. Refusals throw before `commitPost`
 * writes anything, so the post is still failed; any other error may follow a
 * partial requeue, so it never ends the retries.
 */
async function recordRefusedRetry(doc: QueryDocumentSnapshot, error: unknown, now: number): Promise<'waits' | 'gave_up' | null> {
  const data = doc.data();
  const mark = data.ourSideFailure as OurSideMark | undefined;
  const refusal = isPostingGuardRefusal(error) || isDailyCapRefusal(error);
  const lasting = isPostingGuardRefusal(error) && error.code !== 'posting_too_close';
  if (!lasting) {
    if (!mark?.retryAfter) return null;
    const next = now + RETRY_AGAIN_MS;
    if (!mark.firstAt || withinOurSideWindow(mark.kind, mark.firstAt.toMillis(), next)) {
      await doc.ref.update({ 'ourSideFailure.retryAfter': Timestamp.fromMillis(next) });
      return 'waits';
    }
    if (!refusal) return null;
  }
  const platformError = retryRefusedError(error);
  await doc.ref.update({
    [`platformStatus.${data.platform}`]: { ...platformError, failedAt: Timestamp.now() },
    errorMessage: platformError.errorMessage,
    ourSideFailure: FieldValue.delete(),
    updatedAt: Timestamp.now(),
  });
  return 'gave_up';
}

/**
 * A held post Antwork stopped trying, already saved as such. The webhook and
 * Slack heard nothing while it waited (#3628), and a YouTube video's owner was
 * last emailed that it is waiting, so both hear now that it did not go out.
 */
async function announceGaveUp(doc: QueryDocumentSnapshot): Promise<void> {
  const data = doc.data();
  if ((data.ourSideFailure as OurSideMark | undefined)?.kind === 'youtube_upload_quota') {
    await captureServer(data.ownerId as string | undefined, EVENTS.POST_PUBLISH_FAILED, {
      platform: data.platform,
      post_id: doc.id,
      workspace_id: data.workspaceId,
      reason: 'held_gave_up',
      created_via: data.createdVia ?? 'unknown',
      trigger: 'retry',
      retry_surface: 'internal_retry',
      retryable: false,
      failure_kind: 'ours',
      auto_retry: false,
      retry_after: null,
      ...heldGaveUpFields(true, doc.id),
    });
  }
  await emitPostEvent('post.failed', doc.id, data.workspaceId as string);
}

/** How far past its window a held upload is still looked for: the cron being down for a while, not old posts. */
const LAPSED_FOR_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * YouTube uploads whose window ran out with no answer (their last retries hit
 * an error, or no run came): nothing would send them or say so any more, so
 * they stop waiting here. Saved in a transaction that reads the post again,
 * so one its owner has just rescheduled is left alone.
 */
async function endLapsedHolds(now: number): Promise<number> {
  const db = getAdminDb();
  const cutoff = now - YOUTUBE_QUOTA_RETRY_WINDOW_MS;
  const snap = await db
    .collection('posts')
    .where('ourSideFailure.firstAt', '<', Timestamp.fromMillis(cutoff))
    .where('ourSideFailure.firstAt', '>=', Timestamp.fromMillis(cutoff - LAPSED_FOR_MS))
    .orderBy('ourSideFailure.firstAt', 'asc')
    .limit(BATCH)
    .get();
  const lapsed = (data: Record<string, unknown> | undefined) => {
    const mark = data?.ourSideFailure as OurSideMark | undefined;
    return (
      data?.status === 'failed' && !data.deletedAt && mark?.kind === 'youtube_upload_quota' &&
      Boolean(mark.firstAt) && !withinOurSideWindow(mark.kind, mark.firstAt!.toMillis(), now)
    );
  };
  let ended = 0;
  for (const doc of snap.docs) {
    if (!lapsed(doc.data())) continue;
    const saved = await db.runTransaction(async (tx) => {
      if (!lapsed((await tx.get(doc.ref)).data())) return false;
      const platformError = youtubeAllowanceGaveUp();
      tx.update(doc.ref, {
        'platformStatus.youtube': { ...platformError, failedAt: Timestamp.now() },
        errorMessage: platformError.errorMessage,
        ourSideFailure: FieldValue.delete(),
        updatedAt: Timestamp.now(),
      });
      return true;
    });
    if (!saved) continue;
    await announceGaveUp(doc);
    ended++;
  }
  return ended;
}

export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const db = getAdminDb();
    const now = Date.now();
    const cutoff = Timestamp.fromMillis(now - MAX_OUR_SIDE_RETRY_WINDOW_MS);
    const snap = await db
      .collection('posts')
      .where('ourSideFailure.firstAt', '>=', cutoff)
      .orderBy('ourSideFailure.firstAt', 'asc')
      .limit(BATCH)
      .get();

    const due: { doc: QueryDocumentSnapshot; youtube: boolean }[] = [];
    for (const doc of snap.docs) {
      const data = doc.data();
      // Published since, or already requeued and waiting on its task, or
      // rescheduled or moved back to a draft by its owner while held: their
      // own send replaces this one, so it never goes out twice (#3628).
      if (data.status !== 'failed' || !data.platform || data.deletedAt) continue;
      // The query reads the longest window; each kind keeps its own.
      const mark = data.ourSideFailure as OurSideMark | undefined;
      if (mark?.firstAt && !withinOurSideWindow(mark.kind, mark.firstAt.toMillis(), now)) continue;
      // Waiting for a reset, e.g. midnight Pacific for YouTube uploads.
      if (mark?.retryAfter && mark.retryAfter.toMillis() > now) continue;
      due.push({ doc, youtube: mark?.kind === 'youtube_upload_quota' });
    }

    // Uploads that waited for YouTube's reset compete for the new allowance:
    // paid workspaces' go now, the rest a few minutes later, so the paid ones
    // reach YouTube first (#3493). An unreadable plan goes now.
    const paidByWorkspace = new Map<string, Promise<boolean>>();
    const paid = (workspaceId: string) => {
      if (!paidByWorkspace.has(workspaceId)) {
        paidByWorkspace.set(workspaceId, workspaceHasPaidPlan(db, workspaceId).then((p) => p ?? true));
      }
      return paidByWorkspace.get(workspaceId)!;
    };
    const ordered = await releaseOrder(due, (d) => paid(d.doc.data().workspaceId as string));

    let requeued = 0;
    let skipped = 0;
    let gaveUp = 0;
    for (const { item: { doc }, later } of ordered) {
      const data = doc.data();
      try {
        await requeueSpaced(doc, data.workspaceId as string, later ? new Date(now + UNPAID_RELEASE_DELAY_MS) : undefined);
        await doc.ref.update({ 'ourSideFailure.attempts': ((data.ourSideFailure?.attempts as number) ?? 0) + 1 });
        requeued++;
      } catch (error) {
        // error-reporting: log-only — a daily cap or posting guard refusing
        // this one post; the post records it (`recordRefusedRetry`): it waits
        // for the next run, or says why it stopped.
        let outcome: 'waits' | 'gave_up' | null = null;
        try {
          outcome = await recordRefusedRetry(doc, error, now);
        } catch (recordError) {
          await reportServerError(recordError, 'cron.retry_our_side_failures.record_refusal');
        }
        if (outcome === 'gave_up') {
          gaveUp++;
          await announceGaveUp(doc);
        }
        log.warn('our-side retry skipped', { postId: doc.id, outcome, error: error instanceof Error ? error.message : String(error) });
        skipped++;
      }
    }

    // Its own catch, like the jobs below.
    try {
      gaveUp += await endLapsedHolds(now);
    } catch (error) {
      await reportServerError(error, 'cron.retry_our_side_failures.end_lapsed');
    }

    // Posts scheduled further out than Cloud Tasks accepts (paid plans
    // schedule any time) get their task here once within range. Same hourly
    // job, so no new scheduler; its own catch so a failure here never hides
    // the retries above.
    let deferred: DeferredMintRun | null = null;
    try {
      deferred = await mintDueDeferredTasks();
    } catch (error) {
      await reportServerError(error, 'cron.mint_deferred_tasks');
    }

    // Routines whose latest due time passed its grace window with no run from
    // the user's AI: recorded as missed, shown on the Routines page. Its own
    // catch, like the deferred tasks.
    let routines: { checked: number; missed: number } | null = null;
    try {
      routines = await markMissedRoutineRuns();
    } catch (error) {
      await reportServerError(error, 'cron.routine_missed_runs');
    }

    // Repeating posts and the evergreen queue make their next posts here too
    // (`runRecurrences`): same hourly job, its own catch.
    let recurrences: RecurrenceRun | null = null;
    try {
      recurrences = await runRecurrences();
    } catch (error) {
      await reportServerError(error, 'cron.run_recurrences');
    }

    // Without `attempted` / `updated` / `failed`, like connect-sweep: an hour
    // with nothing to retry is the healthy case, not a dead run.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'retry_our_side_failures',
      marked: snap.size,
      requeued,
      skipped,
      gaveUp,
      deferredMinted: deferred?.minted ?? null,
      routinesMissed: routines?.missed ?? null,
      recurrencePosts: recurrences ? recurrences.repeatPosts + recurrences.evergreenPosts : null,
    });

    return NextResponse.json({ success: true, marked: snap.size, requeued, skipped, gaveUp, deferred, routines, recurrences });
  } catch (error) {
    await reportServerError(error, 'cron.retry_our_side_failures');
    return NextResponse.json({ error: 'Failed to retry our-side failures' }, { status: 500 });
  }
}
