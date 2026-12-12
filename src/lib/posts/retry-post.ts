import { FieldValue, Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { commitPost } from '@/lib/posts/commit-post';
import type { QuotaSurface } from '@/lib/quota-helpers';
import { emitPostEvent } from '@/lib/webhooks/emit';
import type { RetrySurface } from './retry-surface';
import type { YouTubeSendOptions } from './youtube-send-gate';

/**
 * Re-queue a failed post one minute out, or at `at` when the caller has a slot.
 *
 * Shared by the agent's internal route and the web's `/api/posts/retry`, so a
 * retry from the Posts list and one from `publish_post` on a failed post are the same
 * transition: platform errors cleared, a slot committed, a fresh Cloud Task.
 * Callers own auth and the "is it actually failed" refusal, because each
 * answers that differently (a machine code for the agent, a sentence for the
 * browser). Throws `PostQuotaExceededError` from `commitPost` when the plan is
 * spent.
 *
 * An approved post retries straight through; one that never had a yes in a
 * workspace that now requires it is held for approval instead
 * (`pendingApproval`), its old task already cancelled above.
 *
 * The post is stamped `publishTrigger: 'retry'` and `retrySurface` (who asked:
 * `via`), so the `post_published` or `post_publish_failed` that follows says it
 * was a retry and from where (#3041). Without it a post that failed for good
 * (`retryable: false`) and then went out read as `trigger: scheduled`, as if
 * Antwork had re-sent it on its own; every such case traced back to a person,
 * their AI, or the our-side retry cron. `via` is its own argument because the
 * quota `surface` cannot tell them apart: the MCP route and the cron both
 * count as `internal_retry`.
 */
export async function requeueFailedPost(
  postDoc: DocumentSnapshot,
  workspaceId: string,
  surface: QuotaSurface,
  via: RetrySurface,
  at?: Date,
  /** A YouTube post: the owner's yes with this retry, or how one without it is answered (`youtube-send-gate.ts`). */
  youtube?: YouTubeSendOptions,
): Promise<{ scheduledFor: Date; platform: string; pendingApproval?: true; youtubeConsent?: true }> {
  const postData = postDoc.data()!;
  const platform = postData.platform as string;

  if (postData.cloudTaskName) {
    try {
      await CloudTasksService.cancelScheduledPost(postData.cloudTaskName as string);
    } catch {
      // error-reporting: log-only — cancelling a task that has already run or
      // expired is the expected case
    }
  }

  const soonest = new Date();
  soonest.setMinutes(soonest.getMinutes() + 1);
  const scheduledFor = at && at > soonest ? at : soonest;

  // A retry is failed -> scheduled, and failed posts hold no slot, so this
  // genuinely consumes one. Commit before minting the task.
  const committed = await commitPost({
    postId: postDoc.id,
    ownerId: postData.ownerId as string,
    workspaceId,
    toStatus: 'scheduled',
    deliverAt: scheduledFor,
    surface,
    // Antwork's own retry (the our-side cron) re-sends a post the plan already
    // accepted and only we held, so the plan's post limit does not refuse it
    // (#3605). A person's Retry, their AI's included, is counted as before.
    exemptFromPlanQuota: via === 'internal_retry',
    fields: {
      platformStatus: FieldValue.delete(),
      errorMessage: FieldValue.delete(),
      // In the same write as the transition, so a post never reads as
      // re-queued without saying who re-queued it.
      publishTrigger: 'retry',
      retrySurface: via,
    },
    ...(youtube ? { youtube } : {}),
  });
  if (committed?.status === 'pending_approval') {
    return { scheduledFor, platform, pendingApproval: true, ...(committed.youtubeConsent ? { youtubeConsent: true as const } : {}) };
  }

  const cloudTaskName = await CloudTasksService.schedulePost(postDoc.id, scheduledFor, platform, false);
  await postDoc.ref.update({ cloudTaskName, updatedAt: Timestamp.now() });
  await emitPostEvent('post.scheduled', postDoc.id, workspaceId);

  return { scheduledFor, platform };
}
