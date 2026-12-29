import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { needsDeferredTask } from '@/lib/posts/schedule-window';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { toDate, uploadsCollection } from './store';
import type { YouTubeUpload } from './types';

/**
 * Queueing an approved upload for its time. The document is what counts: it
 * says `scheduled` and when, and `sweepAt` brings the sweep back to any upload
 * whose task was never made or never ran.
 */

/** How long after its time an upload nobody started is queued again. */
const LATE_MS = 10 * 60 * 1000;
/** An upload beyond Cloud Tasks' window is looked at again once a day. */
const DAY_MS = 24 * 60 * 60 * 1000;

export async function queueSend(upload: Pick<YouTubeUpload, 'id' | 'scheduledFor'>, now = new Date()): Promise<void> {
  let taskName: string | null = null;
  try {
    taskName = await CloudTasksService.scheduleYouTubeUpload(upload.id, upload.scheduledFor);
  } catch (error) {
    // The approval stands, and the sweep queues it again.
    await reportServerError(error, 'youtube_uploads.queue');
  }
  const sweepAt = needsDeferredTask(upload.scheduledFor, now)
    ? new Date(now.getTime() + DAY_MS)
    : taskName
      ? new Date(Math.max(upload.scheduledFor.getTime(), now.getTime()) + LATE_MS)
      : new Date(Math.max(upload.scheduledFor.getTime(), now.getTime() + 60_000));
  const ref = uploadsCollection().doc(upload.id);
  await getAdminDb().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    // Cancelled, moved or already being sent since: this task is not the current one.
    if (data?.status !== 'scheduled' || toDate(data.scheduledFor)?.getTime() !== upload.scheduledFor.getTime()) return;
    tx.update(ref, { cloudTaskName: taskName, sweepAt });
  });
}

/** Take a queued task back. One that stays behind does nothing: the time it carries no longer matches. */
export async function cancelSend(taskName: unknown): Promise<void> {
  if (typeof taskName !== 'string' || !taskName) return;
  try {
    await CloudTasksService.cancelScheduledPost(taskName);
  } catch (error) {
    await reportServerError(error, 'youtube_uploads.cancel_task');
  }
}
