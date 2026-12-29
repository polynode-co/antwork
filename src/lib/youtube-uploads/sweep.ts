import { reportServerError } from '@/lib/server-error-reporting';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { deleteFrozen } from './freeze';
import { releaseUpload } from './approve';
import { queueSend } from './queue';
import { readUpload, uploadsCollection } from './store';
import { youtubePageEnabled } from './switch';

/** How long the private copy of a published video is kept. */
export const FROZEN_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const PER_RUN = 100;

/** How often an upload is looked at while the page is switched off. */
const PAUSED_MS = 60 * 60 * 1000;

type Doc = FirebaseFirestore.QueryDocumentSnapshot;

async function settle(doc: Doc, now: Date): Promise<void> {
  const { status, workspaceId } = doc.data();
  if ((status === 'scheduled' || status === 'uploading') && !youtubePageEnabled()) {
    await doc.ref.update({ sweepAt: new Date(now.getTime() + PAUSED_MS) });
    return;
  }
  switch (status) {
    // The request making the copy died: the video goes back to Ready.
    case 'preparing':
      await releaseUpload(doc.id, ['preparing']);
      return;
    // Its copy could not be deleted when it was cancelled.
    case 'canceled':
      await deleteFrozen(String(workspaceId), doc.id);
      await doc.ref.delete();
      return;
    // Its task was never made or never ran, or it is near enough to queue now.
    case 'scheduled':
      await queueSend(readUpload(doc.id, doc.data()), now);
      return;
    // Its worker died, or let it go to be tried again.
    case 'uploading':
      await CloudTasksService.scheduleYouTubeUpload(doc.id, readUpload(doc.id, doc.data()).scheduledFor);
      await doc.ref.update({ sweepAt: new Date(now.getTime() + 5 * 60 * 1000) });
      return;
    // Published long enough ago: the copy goes, the record stays.
    case 'published':
      await deleteFrozen(String(workspaceId), doc.id);
      await doc.ref.update({ 'frozen.deletedAt': new Date(), 'content.mediaUrls': [], sweepAt: null });
      return;
  }
}

/**
 * Finish what is due on YouTube uploads (`sweepAt`). Rides on
 * `cron/connect-sweep`, every 15 minutes. One that fails keeps its time and is
 * tried again on the next run.
 */
export async function sweepYouTubeUploads(now = new Date()): Promise<{ settled: number; failed: number }> {
  const due = await uploadsCollection().where('sweepAt', '<=', now).orderBy('sweepAt').limit(PER_RUN).get();
  let settled = 0;
  let failed = 0;
  let firstError: unknown;
  for (const doc of due.docs) {
    try {
      await settle(doc, now);
      settled += 1;
    } catch (error) {
      // error-reporting: log-only — counted, and reported once below.
      failed += 1;
      firstError ??= error;
    }
  }
  if (failed > 0) await reportServerError(firstError, 'youtube_uploads.sweep', { settled, to_retry: failed });
  return { settled, failed };
}
