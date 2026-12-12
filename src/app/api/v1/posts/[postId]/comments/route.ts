import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { commentsRefusal, commentsRefusalBody } from '@/lib/api-v1/comments';
import { listPostComments, replyToPostComment, setPostCommentHidden, MAX_COMMENTS_LIMIT, DEFAULT_COMMENTS_LIMIT } from '@/lib/comments/service';

/**
 * `GET /api/v1/posts/{id}/comments` — the comments on a published post, read
 * live from the network, newest first with replies one level deep.
 * `POST /api/v1/posts/{id}/comments` — reply, in public, as the account the
 * post went out from: `{ text, commentId? }`; no `commentId` answers the post.
 *
 * The engine is `src/lib/comments/service.ts`, shared with the web app and
 * MCP (`get_post(include_comments)`, `reply_to_comment`). Which networks
 * allow what is in `src/lib/comments/registry.ts`; one that does not answers
 * 409 `comments_unsupported`.
 */
async function handleGet(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const rawLimit = request.nextUrl.searchParams.get('limit');
    const limit = rawLimit === null ? DEFAULT_COMMENTS_LIMIT : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMENTS_LIMIT) {
      return apiError(400, 'invalid_request_error', 'invalid_limit', `\`limit\` must be an integer between 1 and ${MAX_COMMENTS_LIMIT}.`, 'limit', headers);
    }

    const { postId } = await params;
    const result = await listPostComments(postId, { actorId: ownerId, surface: 'api' }, { limit, cursor: request.nextUrl.searchParams.get('cursor') });
    if (!result.ok) return commentsRefusal(result, headers);
    const { postId: id, platform, accountId, comments, nextCursor, reply, moderation, olderThanSearchWindow, note, cachedAt } = result;
    return NextResponse.json(
      {
        postId: id,
        platform,
        accountId,
        comments,
        nextCursor,
        reply,
        moderation,
        ...(olderThanSearchWindow ? { olderThanSearchWindow, note } : {}),
        ...(cachedAt ? { cachedAt } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.comments.list', ownerId);
  }
}

async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — an unreadable body is refused as invalid_body below.
      .catch(() => null)) as { text?: unknown; commentId?: unknown } | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"text": "...", "commentId": "..."}`.', undefined, headers);
    }
    if (typeof body.text !== 'string') {
      return apiError(400, 'invalid_request_error', 'invalid_text', '`text` must be a string.', 'text', headers);
    }
    if (body.commentId != null && typeof body.commentId !== 'string') {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`commentId` must be a string.', 'commentId', headers);
    }

    const { postId } = await params;
    const commentId = (body.commentId as string | undefined) || null;
    const text = body.text;
    // The path is part of the request: one key reused on another post is a
    // different request, not a replay.
    const key = { postId, action: 'comment', commentId, text };
    return await withIdempotency(request, ownerId, key, headers, async () => {
      const result = await replyToPostComment(postId, commentId, text, { actorId: ownerId!, surface: 'api' });
      if (!result.ok) {
        // error-reporting: log-only — the comments engine refused the reply; stored as the idempotent answer.
        return commentsRefusalBody(result);
      }
      return { status: 201, body: { postId: result.postId, platform: result.platform, comment: result.comment } };
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.comments.reply', ownerId);
  }
}

/** Hide or unhide a comment: `{ commentId, hidden }` (`setPostCommentHidden`). Setting a state twice is harmless, so no idempotency key. */
async function handlePatch(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — an unreadable body is refused as invalid_body below.
      .catch(() => null)) as { commentId?: unknown; hidden?: unknown } | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.commentId !== 'string' || !body.commentId.trim() || typeof body.hidden !== 'boolean') {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"commentId": "...", "hidden": true}`.', undefined, headers);
    }

    const { postId } = await params;
    const result = await setPostCommentHidden(postId, body.commentId, body.hidden, { actorId: ownerId });
    if (!result.ok) return commentsRefusal(result, headers);
    return NextResponse.json(
      { postId: result.postId, platform: result.platform, commentId: result.commentId, hidden: result.hidden },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.comments.hide', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/posts/{postId}/comments', handleGet);
export const POST = withApiRequestAnalytics('POST /v1/posts/{postId}/comments', handlePost);
export const PATCH = withApiRequestAnalytics('PATCH /v1/posts/{postId}/comments', handlePatch);
