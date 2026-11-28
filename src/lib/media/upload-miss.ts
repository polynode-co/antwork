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
 *
 * A ChatGPT send held for its image (`src/lib/posts/awaiting-media.ts`, #3555)
 * queues the same check with `awaitingSend` and no ticket: the event then
 * carries `awaiting_send: true`, so the email says the approved post goes out
 * as soon as the image is added. Once per hold (`awaitingMedia.noticedAt`),
 * even when this post's upload already had its email: that one did not say
 * the post was approved.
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
  /** The upload address; absent for a held send (`awaitingSend`). */
  ticketId?: string;
  userId: string;
  workspaceId: string;
  postIds: string[];
  /** A ChatGPT send held until its image arrives: checks the hold, not a ticket. */
  awaitingSend?: true;
}

/** The hold's field on the post (`AWAITING_MEDIA_FIELD`; not imported, the module imports this one). */
const AWAITING_MEDIA = 'awaitingMedia';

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

function iso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  const toDate = (value as { toDate?: () => Date } | null)?.toDate;
  return typeof toDate === 'function' ? toDate.call(value).toISOString() : null;
}

/** The held send, for the email: the post goes out when the image is added, until `approval_valid_until`. */
function heldProperties(hold: Record<string, unknown>): Record<string, unknown> {
  return {
    awaiting_send: true,
    send_action: hold.action === 'schedule' ? 'schedule' : 'publish',
    scheduled_for: iso(hold.scheduledFor),
    approval_valid_until: iso(hold.validUntil),
  };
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
  const held = task.awaitingSend === true;

  // The TTL policy may already have deleted the ticket; then the posts decide.
  if (!held) {
    if (!task.ticketId) return 'no_posts';
    const ticket = await db.collection(UPLOAD_TICKETS_COLLECTION).doc(task.ticketId).get();
    if (ticket.exists && ticket.data()?.used === true) return 'uploaded';
  }

  const missed: { id: string; platform: string; hold?: Record<string, unknown> }[] = [];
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
      const platform = typeof post.platform === 'string' ? post.platform : '';
      if (held) {
        // The hold was released or dropped meanwhile: nothing to say.
        const hold = post[AWAITING_MEDIA] as Record<string, unknown> | undefined;
        if (!hold || typeof hold !== 'object') return 'skip' as const;
        if (hold.noticedAt) return 'noticed' as const;
        tx.update(ref, { [AWAITING_MEDIA]: { ...hold, noticedAt: new Date() }, mediaUploadMissedAt: new Date() });
        return { platform, hold };
      }
      if (post.mediaUploadMissedAt) return 'noticed' as const;
      tx.update(ref, { mediaUploadMissedAt: new Date() });
      return { platform };
    });
    if (result === 'media') sawMedia = true;
    else if (result === 'noticed') sawNoticed = true;
    else if (result !== 'skip') missed.push({ id: postId, ...result });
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
      ...(first.hold ? heldProperties(first.hold) : {}),
    },
    undefined,
    { surface: 'mcp' }
  );
  return 'missed';
}
