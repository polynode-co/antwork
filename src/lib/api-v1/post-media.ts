import { getAdminDb } from '@/lib/firebase-admin';
import type { ApiErrorType } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { attachMedia } from '@/lib/posts/attach-media';
import { resolveMediaRefs } from '@/lib/media/library';
import { editRefusal } from '@/lib/posts/update-post';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { isDocumentId } from '@/lib/firestore-ids';

/**
 * One post's media set as `PUT /api/v1/posts/{id}/media` makes it, for that
 * route and for each entry of `PUT /api/v1/posts/media` (#3181). One function,
 * so a post's media changes the same way whether it is sent alone or in a
 * batch.
 *
 * MCP `attach_media`: `attachMedia` in `replace` mode, so the list becomes
 * exactly `media` (reordered, trimmed, or `[]` to clear it), each a library
 * media id or URL. Each file must be one this workspace's library holds; a URL
 * already on the post is always accepted, so reordering an older post never
 * fails on its own media.
 */

/** Files one post can carry, whatever the platform: the largest carousel (Instagram, 10) with room. */
const MAX_POST_MEDIA = 20;

type Json = Record<string, unknown>;

/** An HTTP answer as plain data: the one-post route sends it, the batch puts it on the post's row. */
export interface PostMediaAnswer {
  status: number;
  body: Json;
}

/** The error envelope as an answer. */
const refuse = (status: number, type: ApiErrorType, code: string, message: string, param?: string): PostMediaAnswer => ({
  status,
  body: { error: { type, code, message, ...(param ? { param } : {}) } },
});

const notFound = (postId: string) => refuse(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`);

/** A `media` list checked for shape alone; null when it is well formed. */
export function mediaListProblem(media: unknown): PostMediaAnswer | null {
  if (!Array.isArray(media) || media.some((m) => typeof m !== 'string' || !m)) {
    return refuse(400, 'invalid_request_error', 'invalid_media', '`media` must be an array of media ids or URLs; `[]` clears it.', 'media');
  }
  if (media.length > MAX_POST_MEDIA) {
    return refuse(400, 'invalid_request_error', 'invalid_media', `A post carries at most ${MAX_POST_MEDIA} files.`, 'media');
  }
  return null;
}

/**
 * Set one post's media to exactly *media*, a well-formed list
 * (`mediaListProblem`). 200 with the post as it now stands, or the refusal.
 */
export async function setOnePostMedia(input: { ownerId: string; postId: string; media: string[] }): Promise<PostMediaAnswer> {
  const { ownerId, postId, media } = input;
  const db = getAdminDb();
  const snap = isDocumentId(postId) ? await db.collection('posts').doc(postId).get() : null;
  const post = snap?.exists ? (snap.data() as Json) : undefined;
  if (!post || post.deletedAt || !(await isWorkspaceMember(ownerId, String(post.workspaceId ?? '')))) {
    return notFound(postId);
  }
  // The same rule as PATCH: once any platform has it, a change would not reach it.
  const notEditable = editRefusal(post);
  if (notEditable?.kind === 'published') {
    return refuse(409, 'invalid_request_error', 'post_already_published', 'This post is already published; its media cannot change.');
  }
  if (notEditable) {
    return refuse(
      409,
      'invalid_request_error',
      'post_not_editable',
      `Only a draft, scheduled or failed post can be edited; this one is ${String(notEditable.status)}.`,
    );
  }

  const workspaceId = String(post.workspaceId ?? '');
  // A library id becomes its item's URL, in place.
  const resolved = await resolveMediaRefs(workspaceId, media);
  if (!resolved.ok) {
    return refuse(
      400,
      'invalid_request_error',
      'media_not_found',
      `No media \`${resolved.missing[0]}\` in this workspace's library. List it with GET /api/v1/media.`,
      'media',
    );
  }
  const outcome = await attachMedia({
    postIds: [postId],
    urls: resolved.urls,
    mode: 'replace',
    actorId: ownerId,
    workspaceId,
  });
  if (!outcome.ok) {
    // error-reporting: log-only — a file outside this workspace's library:
    // the caller uploads it first (POST /api/v1/media).
    return refuse(
      400,
      'invalid_request_error',
      'media_not_in_library',
      `Not in this workspace's media library: ${outcome.refusal.notInLibrary.join(', ')}.`,
      'media',
    );
  }
  const missed = outcome.notAttached[0];
  if (missed?.reason === 'post_already_published') {
    return refuse(409, 'invalid_request_error', 'post_already_published', missed.message);
  }
  if (missed?.reason === 'post_not_found') return notFound(postId);
  if (missed) {
    // `attachMedia` reported the failed write already.
    return refuse(500, 'api_error', 'internal_error', 'Something went wrong on our end.');
  }

  const fresh = (await db.collection('posts').doc(postId).get()).data() as Json;
  return {
    status: 200,
    body: {
      ...(await postDetail(postId, fresh)),
      // Instagram shows media it has seen on the account before to fewer people.
      ...(outcome.originalityWarning ? { originalityWarning: outcome.originalityWarning } : {}),
    },
  };
}
