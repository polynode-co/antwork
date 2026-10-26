import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

/**
 * Move a scheduled post back to draft, cancelling the Cloud Task that would
 * have published it.
 *
 * The task is the whole point. A status write alone leaves the queued task
 * alive, so a post moved back to draft publishes anyway at its old time. The
 * web app's "Move to draft" (`api/posts/disapprove`) has always cancelled it;
 * the agent's `unschedule-post` route, `update_post(status="draft")` and a web
 * edit to `draft` run this.
 *
 * Quota is deliberately not released, matching disapprove. Scheduling spends
 * an allowance and un-scheduling does not refund it.
 *
 * Its own module, not `schedule-post.ts`: `post-scheduled-coverage.test.ts`
 * reads sources, and this path must never emit `post_scheduled`.
 */
export async function unschedulePostById(postId: string, previous: Record<string, unknown>): Promise<void> {
  const cloudTaskName = previous.cloudTaskName;
  const hasTask = typeof cloudTaskName === 'string' && cloudTaskName.length > 0;
  if (hasTask) {
    await CloudTasksService.cancelScheduledPost(cloudTaskName);
  }

  const updateData: Record<string, unknown> = {
    status: 'draft',
    updatedAt: Timestamp.now(),
  };
  if (hasTask) {
    updateData.cloudTaskName = FieldValue.delete();
  }
  await getAdminDb().collection('posts').doc(postId).update(updateData);
}
