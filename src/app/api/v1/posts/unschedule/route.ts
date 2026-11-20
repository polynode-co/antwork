import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { loadOwnPost } from '@/lib/api-v1/send';
import { changeBatchAnswer, postErrorRow, postNotFoundRow, readPostIds, type PostErrorRow } from '@/lib/api-v1/post-ids-batch';
import { MAX_BATCH_CHANGE } from '@/lib/api-v1/batch-limits';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { reportServerError } from '@/lib/server-error-reporting';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/unschedule` `{postIds}` — move several scheduled posts
 * back to draft.
 *
 * MCP `update_post(post_ids=…, status="draft")`: each post through the
 * one-post unschedule (`unschedulePostById`, which cancels the Cloud Task and
 * sets `draft`), answered alone. A post that is not scheduled is answered as
 * it is, with `unscheduled: false`; a published one is its own
 * `post_already_published` row. `write`, as the one-post endpoint. One request
 * against the rate limit.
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
      // error-reporting: log-only — an unreadable body leaves the queue as it
      // was: refused as invalid_body, no task cancelled.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"postIds": ["..."]}`.', undefined, headers);
    }
    const ids = readPostIds(body.postIds, MAX_BATCH_CHANGE, 'postIds');
    if (!ids.ok) return apiError(400, 'invalid_request_error', ids.code, ids.message, ids.param, headers);

    const rows: Array<Record<string, unknown> | PostErrorRow> = [];
    for (const postId of ids.ids) {
      const snap = await loadOwnPost(postId, ownerId);
      if (!snap) {
        rows.push(postNotFoundRow(postId));
        continue;
      }
      const post = snap.data() as Record<string, unknown>;
      if (post.status === 'published') {
        rows.push(
          postErrorRow(postId, 409, 'invalid_request_error', 'post_already_published', 'This post is already published, so it cannot be moved back to draft.'),
        );
        continue;
      }
      const unscheduled = post.status === 'scheduled';
      try {
        if (unscheduled) await unschedulePostById(postId, post);
        const fresh = (await snap.ref.get()).data() as Record<string, unknown>;
        rows.push({ ...(await postDetail(postId, fresh)), unscheduled });
      } catch (error) {
        // One post's failure is ours to look at, and must not stop the rest.
        await reportServerError(error, 'api.v1.posts.unschedule_batch', { distinctId: ownerId });
        rows.push(postErrorRow(postId, 500, 'api_error', 'internal_error', 'This post could not be unscheduled. Retry it.'));
      }
    }
    const answer = changeBatchAnswer('post_unschedule_batch', rows, 'unscheduledCount');
    // The count is of posts that left the queue, not of rows answered.
    answer.body.unscheduledCount = rows.filter((row) => (row as Record<string, unknown>).unscheduled === true).length;
    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.unschedule_batch', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/unschedule', handlePost);
