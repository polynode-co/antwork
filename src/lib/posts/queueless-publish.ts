import { Timestamp, type DocumentReference } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { cronSecret } from '@/lib/cron-secret';
import { PUBLISH_CLAIM_TTL_MS } from '@/lib/posts/publish-claim';
import { savedUnlessDeleted } from '@/lib/posts/post-gone';
import type { PlatformError } from '@/types/database';

/**
 * Publishing on a copy with no Cloud Tasks queue (a self-hosted copy without
 * Google Cloud, or a fresh clone on the Firebase emulators).
 *
 * Antwork's own deployment hands every publish to Cloud Tasks: one task per
 * post at its time, retried by the queue on a transient failure. Without a
 * queue, `CloudTasksService.schedulePost` stores a scheduled post with the
 * `deferred:<postId>` sentinel and no task, and `/api/cron/publish-due`, which
 * the self-hoster calls every minute from any scheduler, does the queue's
 * job: it sends each due `scheduled` post to the publish route, and sends it
 * again while a transient failure leaves it `scheduled` (the route keeps a
 * post `scheduled` between attempts and marks it failed on the last one).
 *
 * The attempt travels in `X-CloudTasks-TaskRetryCount`, the header the
 * publish route already reads, so the route's own rules decide when to give
 * up; the post records the last delivery (`queuelessDispatch`) as the queue
 * would have kept it.
 */

/** Must match `MAX_TASK_ATTEMPTS` in the publish route (and the queue's `max_attempts`). */
export const QUEUELESS_MAX_ATTEMPTS = 5;

/**
 * Minutes after attempt `n - 1` before attempt `n` (index `n - 1`). The gaps
 * add up to more than the publish claim's TTL, so the last attempt never
 * finds a slow upload's live claim and marks the post interrupted while it
 * is still running.
 */
export const QUEUELESS_RETRY_GAPS_MIN = [2, 5, 10, 15] as const;

/**
 * After the last attempt, how long a post may stay `scheduled` before it is
 * marked failed: the publish route never answered (the app stopped mid-call,
 * or `APP_URL` does not reach it).
 */
const GIVE_UP_AFTER_LAST_MS = PUBLISH_CLAIM_TTL_MS + 5 * 60 * 1000;

/** Due posts read per run. */
const BATCH = 100;

/** No queue, and either the emulators or a `CRON_SECRET` to publish with. */
export function publishesWithoutQueue(): boolean {
  if (process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE) return false;
  return Boolean(process.env.FIRESTORE_EMULATOR_HOST) || cronSecret() !== null;
}

/**
 * The request Cloud Tasks would have sent, sent from here without waiting for
 * the answer: a publish can take minutes, and the post records its own
 * outcome. Authenticated with `CRON_SECRET`, or on a local run with the
 * `local-dev` token `oidc-auth.ts` accepts off Cloud Run outside production.
 */
export function sendToPublishRoute(postId: string, platform: string, attempt: number): void {
  sendToLocalRoute(`/api/posts/publish/${platform}`, { postId }, attempt);
}

/** One task's request, sent to this app itself. Nobody waits for it. */
export function sendToLocalRoute(path: string, body: Record<string, unknown>, attempt = 0): void {
  const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cronSecret() ?? 'local-dev'}`,
      'X-CloudTasks-TaskRetryCount': String(attempt),
    },
    body: JSON.stringify(body),
  }).catch((error: unknown) => {
    // error-reporting: log-only — the next publish-due run sends it again,
    // and gives up on the post once its attempts are spent.
    console.warn('A task for %s did not reach %s:', path, base, error);
  });
}

function millis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

type Dispatch = { for?: unknown; attempt?: number; at?: unknown };

/** What a due `scheduled` post needs now. */
export function nextStep(
  scheduledForMs: number,
  last: Dispatch | undefined,
  now: number,
): { send: number } | 'wait' | 'give_up' {
  if (!last || millis(last.for) !== scheduledForMs || typeof last.attempt !== 'number') return { send: 0 };
  const lastAt = millis(last.at) ?? 0;
  const next = last.attempt + 1;
  if (next >= QUEUELESS_MAX_ATTEMPTS) return now - lastAt >= GIVE_UP_AFTER_LAST_MS ? 'give_up' : 'wait';
  const gap = QUEUELESS_RETRY_GAPS_MIN[last.attempt] * 60 * 1000;
  return now - lastAt >= gap ? { send: next } : 'wait';
}

/**
 * Record a delivery on the post, then send it. The record is a transaction
 * on the state this run read, so two runs that overlap send it once.
 */
async function claimAndSend(
  ref: DocumentReference,
  platform: string,
  scheduledFor: Timestamp,
  attempt: number,
  seen: Dispatch | undefined,
  now: Date,
): Promise<boolean> {
  const db = getAdminDb();
  const taken = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (data?.status !== 'scheduled' || millis(data.scheduledFor) !== scheduledFor.toMillis()) return false;
    const current = data.queuelessDispatch as Dispatch | undefined;
    if (millis(current?.at) !== millis(seen?.at)) return false;
    tx.update(ref, { queuelessDispatch: { for: scheduledFor, attempt, at: Timestamp.fromDate(now) } });
    return true;
  });
  if (taken) sendToPublishRoute(ref.id, platform, attempt);
  return taken;
}

/**
 * Publish now without a queue: the first delivery, recorded so the next
 * publish-due run counts it rather than sending it again at once.
 */
export async function publishNowWithoutQueue(postId: string, platform: string, scheduledFor: Date): Promise<void> {
  try {
    await getAdminDb()
      .collection('posts')
      .doc(postId)
      .update({ queuelessDispatch: { for: Timestamp.fromDate(scheduledFor), attempt: 0, at: Timestamp.now() } });
  } catch (error) {
    // error-reporting: log-only — without the record the next run sends it
    // again as attempt 0, and the publish claim keeps that from posting twice.
    console.warn('Could not record the publish of %s:', postId, error);
  }
  sendToPublishRoute(postId, platform, 0);
}

const GAVE_UP: PlatformError = {
  status: 'failed',
  errorMessage: 'Antwork tried to publish this post several times and never got an answer from its publisher.',
  actionableAdvice: 'Publish it again. If this keeps happening, check that the app is running and that APP_URL reaches it.',
};

export interface PublishDueRun {
  due: number;
  sent: number;
  waiting: number;
  gaveUp: number;
}

/** One run of `/api/cron/publish-due`. */
export async function publishDuePosts(now: Date = new Date()): Promise<PublishDueRun> {
  const db = getAdminDb();
  const snap = await db
    .collection('posts')
    .where('status', '==', 'scheduled')
    .where('scheduledFor', '<=', Timestamp.fromDate(now))
    .orderBy('scheduledFor', 'asc')
    .limit(BATCH)
    .get();

  const run: PublishDueRun = { due: snap.size, sent: 0, waiting: 0, gaveUp: 0 };
  for (const doc of snap.docs) {
    const data = doc.data();
    const scheduledFor = data.scheduledFor;
    if (data.deletedAt || typeof data.platform !== 'string' || !(scheduledFor instanceof Timestamp)) continue;
    const last = data.queuelessDispatch as Dispatch | undefined;
    const step = nextStep(scheduledFor.toMillis(), last, now.getTime());
    if (step === 'wait') {
      run.waiting++;
    } else if (step === 'give_up') {
      // A post deleted since the query must not end the run for the others.
      const recorded = await savedUnlessDeleted(doc.id, doc.ref.update({
        [`platformStatus.${data.platform}`]: { ...GAVE_UP, failedAt: Timestamp.now() },
        status: 'failed',
        errorMessage: GAVE_UP.errorMessage,
        deadLetteredAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      }));
      if (recorded) run.gaveUp++;
    } else if (await claimAndSend(doc.ref, data.platform, scheduledFor, step.send, last, now)) {
      run.sent++;
    }
  }
  return run;
}
