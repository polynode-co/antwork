/**
 * An AI's upload that never arrived, noticed while the user is still around.
 *
 * `add_media(upload=...)` hands the AI a one-time address and its sandbox
 * PUTs the file there. When the sandbox cannot (claude.ai's network allowlist,
 * ChatGPT's sandbox with no internet, no file in the sandbox at all) the
 * address expires unused and the draft is left without its video. Claude's and ChatGPT's
 * upload addresses can go unused, and a new user who drafted, asked for an address and never
 * sent anything is stopped right there. The tool answer already says
 * what to do (`ifUploadBlocked`), but nothing reached the user unless their AI
 * passed it on, and `drafted-never-published` only follows up two days later.
 *
 * So minting an address for posts also queues one check for after it has
 * expired (`UPLOAD_MISS_CHECK_DELAY_SECONDS`). If the address went unused and
 * the post still has no media, `media_upload_missed` is captured for the
 * post's author. The PostHog workflow of the same name emails them a link to
 * that draft with its media picker open (`lifecycle/media-upload-missed.ts`),
 * where an upload works from any browser, phone included.
 *
 * Once per post (`mediaUploadMissedAt`): an AI that retries hands out several
 * addresses for the same draft, and one email covers them all.
 */

import { log } from '@/lib/log';
import { getAdminDb } from '@/lib/firebase-admin';
import { EVENTS } from '@/lib/events';
import { captureServer } from '@/lib/server-analytics';
import { isMediaRequired } from '@/lib/platforms/common/media-specs';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { UPLOAD_TICKETS_COLLECTION, UPLOAD_TICKET_TTL_SECONDS } from './upload-ticket';

/**
 * Ten minutes past the address's expiry. The expiry is only checked when an
 * upload starts, so a large video started at minute nine can still be
 * arriving; the post gaining media is what says it landed.
 */
export const UPLOAD_MISS_CHECK_DELAY_SECONDS = UPLOAD_TICKET_TTL_SECONDS + 600;

/** Statuses where a missing file still matters: not sent, not deleted. */
const OPEN_STATUSES = new Set(['draft', 'scheduled']);

export interface UploadMissTask {
  ticketId: string;
  userId: string;
  workspaceId: string;
  postIds: string[];
}

export type UploadMissOutcome =
  | 'no_posts'
  | 'uploaded'
  | 'has_media'
  | 'already_noticed'
  | 'missed';

/**
 * Queue the check for a freshly minted address. Best effort: a check that
 * cannot be queued costs one follow-up email, never the upload address.
 */
export async function queueUploadMissCheck(task: UploadMissTask): Promise<void> {
  if (task.postIds.length === 0) return;
  try {
    await CloudTasksService.enqueueUploadMissCheck(task, UPLOAD_MISS_CHECK_DELAY_SECONDS);
  } catch (error) {
    // error-reporting: log-only — a lost check only skips one follow-up email.
    log.warn('upload miss check not queued', {
      event: 'upload_miss_check_enqueue_failed',
      scope: 'media.upload_miss',
      workspaceId: task.workspaceId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function hasMedia(post: Record<string, unknown>): boolean {
  const content = (post.content ?? {}) as { mediaUrls?: unknown };
  return Array.isArray(content.mediaUrls) && content.mediaUrls.some((u) => typeof u === 'string' && u.length > 0);
}

/**
 * Run by `POST /api/internal/media/upload-miss`. Captures at most one
 * `media_upload_missed` per address, for the first of its posts that is still
 * open and still without media, and marks every such post so a retried
 * address for the same draft does not email again.
 */
export async function checkUploadMiss(task: UploadMissTask): Promise<UploadMissOutcome> {
  if (!task.postIds?.length) return 'no_posts';
  const db = getAdminDb();

  // The TTL policy may already have deleted the ticket; then the posts decide.
  const ticket = await db.collection(UPLOAD_TICKETS_COLLECTION).doc(task.ticketId).get();
  if (ticket.exists && ticket.data()?.used === true) return 'uploaded';

  const missed: { id: string; platform: string }[] = [];
  let sawMedia = false;
  let sawNoticed = false;
  for (const postId of task.postIds) {
    const ref = db.collection('posts').doc(postId);
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const post = snap.exists ? (snap.data() as Record<string, unknown>) : null;
      if (!post || post.deletedAt || !OPEN_STATUSES.has(String(post.status))) return 'skip' as const;
      if (post.workspaceId !== task.workspaceId) return 'skip' as const;
      if (hasMedia(post)) return 'media' as const;
      if (post.mediaUploadMissedAt) return 'noticed' as const;
      tx.update(ref, { mediaUploadMissedAt: new Date() });
      return { platform: typeof post.platform === 'string' ? post.platform : '' };
    });
    if (result === 'media') sawMedia = true;
    else if (result === 'noticed') sawNoticed = true;
    else if (result !== 'skip') missed.push({ id: postId, platform: result.platform });
  }

  if (missed.length === 0) {
    if (sawMedia) return 'has_media';
    return sawNoticed ? 'already_noticed' : 'no_posts';
  }

  const first = missed[0];
  await captureServer(
    task.userId,
    EVENTS.MEDIA_UPLOAD_MISSED,
    {
      post_id: first.id,
      workspace_id: task.workspaceId,
      platform: first.platform,
      media_required: isMediaRequired(first.platform),
      posts_missed: missed.length,
    },
    undefined,
    { surface: 'mcp' }
  );
  return 'missed';
}
