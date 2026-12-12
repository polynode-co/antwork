import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { commentsRefusalBody } from '@/lib/api-v1/comments';
import { changeBatchAnswer, postErrorFromAnswer, postErrorRow, readPostIds, type PostErrorRow } from '@/lib/api-v1/post-ids-batch';
import { MAX_BATCH_COMMENTS } from '@/lib/api-v1/batch-limits';
import { listPostComments, MAX_COMMENTS_LIMIT, DEFAULT_COMMENTS_LIMIT } from '@/lib/comments/service';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * `GET /api/v1/posts/comments?ids=a,b` — the comments on several published
 * posts, each read live from its network.
 *
 * MCP `get_post(post_ids=…, include_comments=True)`: each post through
 * `listPostComments`, the read behind `GET /api/v1/posts/{id}/comments`,
 * answered alone. At most 5 posts, fewer than a plain read, because each one
 * is a live read of its network. `limit` is comments per post; there is no
 * cursor here, so page one post with the one-post endpoint. One request
 * against the rate limit (#3096).
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const query = new URL(request.url).searchParams;

    const ids = readPostIds(query.get('ids'), MAX_BATCH_COMMENTS, 'ids');
    if (!ids.ok) {
      return apiError(400, 'invalid_request_error', ids.code === 'too_many_posts' ? 'too_many_posts' : 'invalid_filter', ids.message, 'ids', headers);
    }
    const rawLimit = query.get('limit');
    const limit = rawLimit === null ? DEFAULT_COMMENTS_LIMIT : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMENTS_LIMIT) {
      return apiError(400, 'invalid_request_error', 'invalid_limit', `\`limit\` must be an integer between 1 and ${MAX_COMMENTS_LIMIT}.`, 'limit', headers);
    }

    const rows = await Promise.all(
      ids.ids.map(async (postId): Promise<Record<string, unknown> | PostErrorRow> => {
        try {
          const result = await listPostComments(postId, { actorId: ownerId!, surface: 'api' }, { limit, cursor: null });
          if (!result.ok) {
            const refused = commentsRefusalBody(result);
            return postErrorFromAnswer(postId, refused.status, refused.body as unknown as Record<string, unknown>);
          }
          const { postId: id, platform, accountId, comments, nextCursor, reply, moderation, olderThanSearchWindow, note, cachedAt } = result;
          return {
            postId: id,
            platform,
            accountId,
            comments,
            nextCursor,
            reply,
            moderation,
            ...(olderThanSearchWindow ? { olderThanSearchWindow, note } : {}),
            ...(cachedAt ? { cachedAt } : {}),
          };
        } catch (error) {
          // One post's read failing is ours to look at, and must not lose the others' comments.
          await reportServerError(error, 'api.v1.posts.comments.list_batch', { distinctId: ownerId });
          return postErrorRow(postId, 500, 'api_error', 'internal_error', "This post's comments could not be read. Retry it.");
        }
      }),
    );
    const answer = changeBatchAnswer('post_comments_batch', rows, 'readCount');
    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.comments.list_batch', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/posts/comments', handleGet);
