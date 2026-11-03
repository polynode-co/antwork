import { FieldValue, Timestamp, type DocumentSnapshot } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { commitPost } from '@/lib/posts/commit-post';
import type { QuotaSurface } from '@/lib/quota-helpers';
import { emitPostEvent } from '@/lib/webhooks/emit';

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
 */
export async function requeueFailedPost(
  postDoc: DocumentSnapshot,
  workspaceId: string,
  surface: QuotaSurface,
  at?: Date,
): Promise<{ scheduledFor: Date; platform: string; pendingApproval?: true }> {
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
    fields: {
      platformStatus: FieldValue.delete(),
      errorMessage: FieldValue.delete(),
    },
  });
  if (committed?.status === 'pending_approval') return { scheduledFor, platform, pendingApproval: true };

  const cloudTaskName = await CloudTasksService.schedulePost(postDoc.id, scheduledFor, platform, false);
  await postDoc.ref.update({ cloudTaskName, updatedAt: Timestamp.now() });
  await emitPostEvent('post.scheduled', postDoc.id, workspaceId);

  return { scheduledFor, platform };
}
