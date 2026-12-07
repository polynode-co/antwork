import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { DEFERRED_TASK_PREFIX, isDeferredTaskName, needsDeferredTask } from './schedule-window';
import { publishesWithoutQueue } from './queueless-publish';

/**
 * Mint the Cloud Task of every scheduled post that was too far out for one.
 *
 * Paid plans schedule any time, but Cloud Tasks accepts nothing more than 30
 * days ahead, so `CloudTasksService.schedulePost` stores such a post with
 * `cloudTaskName: deferred:<postId>` and no task. The hourly cron calls this;
 * once a post is within `TASK_DEFER_DAYS` it gets its real task, and the
 * sentinel is swapped for the task name only if nothing changed it meanwhile
 * (a reschedule, unschedule or delete clears or replaces it first).
 *
 * Reads only deferred posts (a range on the single-field `cloudTaskName`
 * index), so an hour with none costs one empty query.
 */
const BATCH = 100;

export interface DeferredMintRun {
  deferred: number;
  minted: number;
  skipped: number;
}

export async function mintDueDeferredTasks(now: Date = new Date()): Promise<DeferredMintRun> {
  // Without a queue every scheduled post is deferred, and
  // `/api/cron/publish-due` sends it when it is due (`queueless-publish.ts`).
  if (publishesWithoutQueue()) return { deferred: 0, minted: 0, skipped: 0 };
  const db = getAdminDb();
  const snap = await db
    .collection('posts')
    .where('cloudTaskName', '>=', DEFERRED_TASK_PREFIX)
    .where('cloudTaskName', '<', `${DEFERRED_TASK_PREFIX.slice(0, -1)};`)
    .limit(BATCH)
    .get();

  let minted = 0;
  let skipped = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    const at = data.scheduledFor instanceof Timestamp ? data.scheduledFor.toDate() : null;
    if (data.status !== 'scheduled' || !at || typeof data.platform !== 'string') {
      skipped++;
      continue;
    }
    if (needsDeferredTask(at, now)) continue;
    // A post whose time passed while no run minted it goes out now.
    const taskName = await CloudTasksService.schedulePost(doc.id, at, data.platform, at <= now);
    const sentinel = data.cloudTaskName as string;
    const swapped = await db.runTransaction(async (tx) => {
      const fresh = (await tx.get(doc.ref)).data();
      if (fresh?.cloudTaskName !== sentinel || fresh?.status !== 'scheduled') return false;
      tx.update(doc.ref, { cloudTaskName: taskName, updatedAt: Timestamp.now() });
      return true;
    });
    if (swapped) {
      minted++;
    } else {
      // The post changed while the task was being created: drop the task.
      if (!isDeferredTaskName(taskName)) await CloudTasksService.cancelScheduledPost(taskName);
      skipped++;
    }
  }
  return { deferred: snap.size, minted, skipped };
}
