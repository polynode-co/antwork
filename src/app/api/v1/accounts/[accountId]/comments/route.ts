import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { commentsRefusal, commentsRefusalBody } from '@/lib/api-v1/comments';
import { listPostComments, replyToPostComment, MAX_COMMENTS_LIMIT, DEFAULT_COMMENTS_LIMIT } from '@/lib/comments/service';

/**
 * `GET /api/v1/accounts/{id}/comments?platformPostId=…` — the comments on one
 * of the account's own posts on its network, published through Antwork or
 * not, by the `id` (or the permalink) `POST /accounts/{id}/platform-posts:fetch`
 * gave it.
 * `POST /api/v1/accounts/{id}/comments` — reply, in public, as the account:
 * `{ platformPostId, text, commentId? }`; no `commentId` answers the post.
 *
 * MCP `get_post(account_id=…)` and `reply_to_comment(account_id=…)`, through
 * the engine `GET/POST /posts/{id}/comments` share (`src/lib/comments/service.ts`):
 * the same plan, network and reply rules, after a check that the post is one
 * of the account's own newest posts (`findOwnPlatformPost`); anything else is
 * 404 `not_own_post` (#3367). An account that is not one of the caller's is
 * 404 `account_not_found`, as on every `/accounts/{id}` route (#383).
 */
async function handleGet(request: NextRequest, { params }: { params: Promise<{ accountId: string }> }) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const query = request.nextUrl.searchParams;

    const platformPostId = query.get('platformPostId')?.trim() ?? '';
    if (!platformPostId) {
      return apiError(400, 'invalid_request_error', 'invalid_filter', '`platformPostId` is required: the post `id` from POST /accounts/{accountId}/platform-posts:fetch, or its permalink.', 'platformPostId', headers);
    }
    const rawLimit = query.get('limit');
    const limit = rawLimit === null ? DEFAULT_COMMENTS_LIMIT : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_COMMENTS_LIMIT) {
      return apiError(400, 'invalid_request_error', 'invalid_limit', `\`limit\` must be an integer between 1 and ${MAX_COMMENTS_LIMIT}.`, 'limit', headers);
    }

    const { accountId } = await params;
    const result = await listPostComments({ accountId, platformPostId }, { actorId: ownerId, surface: 'api' }, { limit, cursor: query.get('cursor') });
    if (!result.ok) return commentsRefusal(result, headers);
    const { platformPostId: id, platform, comments, nextCursor, reply, olderThanSearchWindow, note, cachedAt } = result;
    return NextResponse.json(
      {
        accountId: result.accountId,
        platformPostId: id,
        platform,
        comments,
        nextCursor,
        reply,
        ...(olderThanSearchWindow ? { olderThanSearchWindow, note } : {}),
        ...(cachedAt ? { cachedAt } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.comments.list', ownerId);
  }
}

async function handlePost(request: NextRequest, { params }: { params: Promise<{ accountId: string }> }) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — an unreadable body is refused as invalid_body below.
      .catch(() => null)) as { platformPostId?: unknown; text?: unknown; commentId?: unknown } | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"platformPostId": "...", "text": "...", "commentId": "..."}`.', undefined, headers);
    }
    if (typeof body.platformPostId !== 'string' || !body.platformPostId.trim()) {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`platformPostId` must be the post `id` from POST /accounts/{accountId}/platform-posts:fetch, or its permalink.', 'platformPostId', headers);
    }
    if (typeof body.text !== 'string') {
      return apiError(400, 'invalid_request_error', 'invalid_text', '`text` must be a string.', 'text', headers);
    }
    if (body.commentId != null && typeof body.commentId !== 'string') {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`commentId` must be a string.', 'commentId', headers);
    }

    const { accountId } = await params;
    const platformPostId = body.platformPostId.trim();
    const commentId = (body.commentId as string | undefined) || null;
    const text = body.text;
    // The path is part of the request: one key reused on another post is a
    // different request, not a replay.
    const key = { accountId, platformPostId, action: 'comment', commentId, text };
    return await withIdempotency(request, ownerId, key, headers, async () => {
      const result = await replyToPostComment({ accountId, platformPostId }, commentId, text, { actorId: ownerId!, surface: 'api' });
      if (!result.ok) {
        // error-reporting: log-only — the comments engine refused the reply; stored as the idempotent answer.
        return commentsRefusalBody(result);
      }
      return { status: 201, body: { accountId, platformPostId: result.platformPostId, platform: result.platform, comment: result.comment } };
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.comments.reply', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/accounts/{accountId}/comments', handleGet);
export const POST = withApiRequestAnalytics('POST /v1/accounts/{accountId}/comments', handlePost);
