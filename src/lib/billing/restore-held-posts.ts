import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { isPausedAccount } from '@/lib/socials/billable-account';
import { schedulePostById } from '@/lib/posts/schedule-post';
import { PostQuotaExceededError } from '@/lib/posts/commit-post';
import { DailyCapRefusal } from '@/lib/posts/daily-cap';
import { PostingGuardRefusal } from '@/lib/posts/posting-guards';

/** Scheduling calls in flight at once: each mints a Cloud Task. */
const CONCURRENCY = 5;

/** A slot this close is gone by the time the task exists; the post stays a draft. */
const MIN_LEAD_MS = 2 * 60_000;

function millis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

export interface RestoreResult {
  /** Back on schedule (or held for approval in a workspace that requires it). */
  restored: number;
  /** Their time passed while held: left as drafts. */
  past: number;
  /** On an account the new plan still pauses: left held for a later upgrade. */
  stillPaused: number;
  /** Refused by a check at commit (daily cap, a duplicate nearby): left as drafts. */
  refused: number;
}

/**
 * Upgrade puts back what the drop to Free took off the queue.
 *
 * `holdPostsOverFree` moved queued posts past Free's limits to draft and
 * stamped `trialHeldAt`. Once a paid plan is live (`syncProSubscription`,
 * after `enforcePlanAccountLimit` has unpaused what the plan allows), every
 * such draft still ahead of now is scheduled again at its own time through
 * `schedulePostById`, the path every other schedule takes: commit, quota and
 * daily cap, approval, then a fresh Cloud Task and `post_scheduled`.
 *
 * The mark is cleared on every post this decides about except one on an
 * account still paused, which waits for a plan that holds it. A post edited
 * or rescheduled by hand meanwhile is no longer a draft and is not read.
 *
 * Reads: the user's drafts (`ownerId` + `status`, an existing index), and the
 * accounts they are on. Best-effort per post; one report per run.
 */
export async function restoreTrialHeldPosts(userId: string, nowMs: number = Date.now()): Promise<RestoreResult> {
  const db = getAdminDb();
  const drafts = await db.collection('posts').where('ownerId', '==', userId).where('status', '==', 'draft').get();
  const held = drafts.docs.filter((doc) => doc.get('trialHeldAt') && !doc.get('deletedAt'));
  const result: RestoreResult = { restored: 0, past: 0, stillPaused: 0, refused: 0 };
  if (held.length === 0) return result;

  const accountIds = [...new Set(held.map((doc) => doc.get('accountId') as string).filter(Boolean))];
  const accounts = await Promise.all(accountIds.map((id) => db.collection('social_accounts').doc(id).get()));
  const paused = new Set(accounts.filter((a) => a.exists && isPausedAccount(a.data() ?? {})).map((a) => a.id));

  let firstError: unknown = null;
  const unmark = (id: string) => db.collection('posts').doc(id).update({ trialHeldAt: FieldValue.delete() });

  for (let i = 0; i < held.length; i += CONCURRENCY) {
    await Promise.all(
      held.slice(i, i + CONCURRENCY).map(async (doc) => {
        const data = doc.data();
        if (paused.has(data.accountId as string)) {
          result.stillPaused += 1;
          return;
        }
        const at = millis(data.scheduledFor);
        try {
          if (at === null || at < nowMs + MIN_LEAD_MS) {
            result.past += 1;
            await unmark(doc.id);
            return;
          }
          await schedulePostById({
            postId: doc.id,
            workspaceId: data.workspaceId as string,
            ownerId: userId,
            at: new Date(at),
            platform: data.platform as string,
            surface: 'plan_restore',
            previous: data,
          });
          result.restored += 1;
          await unmark(doc.id);
        } catch (error) {
          // error-reporting: log-only — a commit refusal (daily cap, a
          // duplicate nearby) is the post's answer and is only counted;
          // anything else is ours, reported once below.
          result.refused += 1;
          const refusal =
            error instanceof DailyCapRefusal ||
            error instanceof PostingGuardRefusal ||
            error instanceof PostQuotaExceededError;
          if (!refusal) firstError ??= error;
          await unmark(doc.id).catch(() => {
            // error-reporting: log-only — the mark only means "try again on upgrade"
          });
        }
      })
    );
  }

  if (firstError) {
    await reportServerError(firstError, 'billing.restore_held_posts', { distinctId: userId, ...result });
  }
  await captureServer(userId, EVENTS.TRIAL_HELD_POSTS_RESTORED, {
    restored: result.restored,
    past: result.past,
    still_paused: result.stillPaused,
    refused: result.refused,
  });
  return result;
}
