import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { loadOwnPost } from '@/lib/api-v1/send';
import { changeBatchAnswer, postErrorRow, postNotFoundRow, readPostIds, type PostErrorRow } from '@/lib/api-v1/post-ids-batch';
import { MAX_BATCH_CHANGE } from '@/lib/api-v1/batch-limits';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { reportServerError } from '@/lib/server-error-reporting';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/delete` `{postIds, deleteFromPlatform?}` — cancel or
 * remove several posts.
 *
 * MCP `delete_post(post_ids=…)`: each post through `deletePostWithCascade`,
 * the one-post `DELETE /api/v1/posts/{id}` (the Cloud Task cancelled, a
 * published post soft-deleted so its history survives, a draft removed),
 * answered alone. An id that is not the caller's post is its own
 * `post_not_found` row, and the rest are still deleted.
 *
 * A POST, not a `DELETE` with a body: proxies and HTTP clients drop a DELETE's
 * body often enough that the ids would not arrive. `deleteFromPlatform: true`
 * also queues the removal of the live posts, which is irreversible and
 * visible to other people, so it is opt-in as on the one-post endpoint, and
 * one answer covers every post in the call. One request against the rate limit.
 */
async function handlePost(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — without a JSON body there are no ids to
      // delete: refused as invalid_body before any post is read.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"postIds": ["..."]}`.', undefined, headers);
    }
    const ids = readPostIds(body.postIds, MAX_BATCH_CHANGE, 'postIds');
    if (!ids.ok) return apiError(400, 'invalid_request_error', ids.code, ids.message, ids.param, headers);
    if (body.deleteFromPlatform !== undefined && typeof body.deleteFromPlatform !== 'boolean') {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`deleteFromPlatform` must be true or false.', 'deleteFromPlatform', headers);
    }
    const deleteFromPlatforms = body.deleteFromPlatform === true;

    const rows: Array<Record<string, unknown> | PostErrorRow> = [];
    for (const postId of ids.ids) {
      // Ownership is checked here rather than left to the helper, so a post
      // belonging to someone else is indistinguishable from one that is gone.
      if (!(await loadOwnPost(postId, ownerId))) {
        rows.push(postNotFoundRow(postId));
        continue;
      }
      try {
        const result = await deletePostWithCascade(postId, { userId: ownerId, deleteFromPlatforms });
        rows.push({
          object: 'post_deleted',
          id: result.postId,
          softDeleted: result.softDeleted,
          platformDeletionQueuedFor: result.platformDeletionQueuedFor,
          platformDeletionUnsupported: result.platformDeletionUnsupported,
        });
      } catch (error) {
        // One post's failure is ours to look at, and must not stop the rest.
        await reportServerError(error, 'api.v1.posts.delete_batch', { distinctId: ownerId });
        rows.push(postErrorRow(postId, 500, 'api_error', 'internal_error', 'This post could not be deleted. Retry it.'));
      }
    }
    const answer = changeBatchAnswer('post_delete_batch', rows, 'deletedCount');
    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.delete_batch', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/delete', handlePost);
