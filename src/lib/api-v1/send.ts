import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isBeyondScheduleHorizon, MAX_SCHEDULE_DAYS } from '@/lib/posts/create-posts';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { commitRefusal, guardRefusal, sendRefusal, type SendRefusal } from './commit-refusals';

/**
 * Sending stored posts from the API: `POST /api/v1/posts/{id}/publish` and
 * `/schedule`.
 *
 * Never a synchronous wait: the post is committed and its Cloud Task queued,
 * the answer is a 202, and the caller polls `GET /api/v1/posts/{id}`. (MCP's
 * `publish_post` polls for 25 seconds because a chat has nobody to poll; a
 * program does.)
 */

type Json = Record<string, unknown>;

export type SendMode = { kind: 'publish' } | { kind: 'schedule'; at: Date };

export type SentOutcome = { ok: true; retried: boolean } | { ok: false; refusal: SendRefusal };

/** The caller's post, or null: another owner's, a deleted one and none all read as missing. */
export async function loadOwnPost(postId: string, ownerId: string): Promise<DocumentSnapshot | null> {
  const snap = await getAdminDb().collection('posts').doc(postId).get();
  const data = snap.exists ? (snap.data() as Json) : undefined;
  if (!data || data.ownerId !== ownerId || data.deletedAt) return null;
  return snap;
}

/**
 * Send one stored post. A publish of a failed post is its retry, as on MCP
 * (`publish_post` on a failed post): the same dispatch guards, then
 * `requeueFailedPost`, which clears the platform's error and queues it a
 * minute out.
 */
export async function sendStoredPost(snap: DocumentSnapshot, mode: SendMode): Promise<SentOutcome> {
  const postId = snap.id;
  const post = snap.data() as Json;
  const workspaceId = String(post.workspaceId ?? '');

  if (mode.kind === 'publish' && post.status === 'failed') {
    if (!post.platform) return { ok: false, refusal: sendRefusal({ kind: 'not_bound' }) };
    const guard = await dispatchRefusal(postId, post, workspaceId);
    if (guard) return { ok: false, refusal: guardRefusal(guard) };
    try {
      await requeueFailedPost(snap, workspaceId, 'api_retry');
    } catch (error) {
      // error-reporting: log-only — a commit refusal is answered with its
      // code; anything else is rethrown to the route's `apiServerError`.
      const refused = commitRefusal(error);
      if (!refused) throw error;
      return { ok: false, refusal: refused };
    }
    return { ok: true, retried: true };
  }

  const outcome =
    mode.kind === 'publish'
      ? await publishPostById({ postId, post, workspaceId, surface: 'api_publish' })
      : await scheduleStoredPost({ postId, post, workspaceId, surface: 'api_schedule', at: mode.at });
  return outcome.ok ? { ok: true, retried: false } : { ok: false, refusal: sendRefusal(outcome.refusal) };
}

/** `scheduledFor` from a schedule body: a future ISO 8601 time inside the window. */
export function parseScheduledFor(
  body: unknown,
): { ok: true; at: Date } | { ok: false; code: string; message: string } {
  const raw = body && typeof body === 'object' && !Array.isArray(body) ? (body as Json).scheduledFor : undefined;
  const at = typeof raw === 'string' ? new Date(raw) : null;
  if (!at || Number.isNaN(at.getTime())) {
    return { ok: false, code: 'invalid_scheduled_for', message: '`scheduledFor` is required: an ISO 8601 date and time.' };
  }
  if (at <= new Date()) {
    return { ok: false, code: 'scheduled_for_in_past', message: '`scheduledFor` must be in the future. Use /publish to send it now.' };
  }
  if (isBeyondScheduleHorizon(at)) {
    return {
      ok: false,
      code: 'scheduled_for_too_far',
      message: `Posts can be scheduled at most ${MAX_SCHEDULE_DAYS} days ahead.`,
    };
  }
  return { ok: true, at };
}

