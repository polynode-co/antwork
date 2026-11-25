import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { listPostComments, replyToPostComment, setPostCommentHidden, type CommentsRefusal } from '@/lib/comments/service';

/**
 * GET  /api/posts/[postId]/comments — the comments on a published post, live
 *      from the network (`?cursor=` for the next page where it pages).
 * POST /api/posts/[postId]/comments — reply: `{ commentId?: string, text }`;
 *      no `commentId` answers the post itself.
 *
 * The post details modal's comments panel. The engine is
 * `src/lib/comments/service.ts`, shared with MCP and `/api/v1`. A refusal
 * answers `{ error: <code>, message, reason? }` with its status; the panel
 * branches on the code.
 */

function refusal(r: CommentsRefusal) {
  // error-reporting: log-only — a product refusal, answered with its code.
  return NextResponse.json(
    {
      error: r.code,
      // `code` is what `client_api_error` groups by.
      code: r.code,
      message: r.message,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.scopes ? { scopes: r.scopes } : {}),
      ...(r.readOnly ? { readOnly: true } : {}),
    },
    { status: r.status },
  );
}

export async function GET(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  let userId: string | undefined;
  const { postId } = await props.params;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const cursor = request.nextUrl.searchParams.get('cursor');
    const result = await listPostComments(postId, { actorId: userId }, { cursor });
    if (!result.ok) return refusal(result);
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.comments.list', {
      body: { error: 'Failed to read comments' },
      distinctId: userId,
    });
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  let userId: string | undefined;
  const { postId } = await props.params;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const body = (await request
      .json()
      // error-reporting: log-only — an unreadable body is refused as invalid_body below.
      .catch(() => null)) as { commentId?: unknown; text?: unknown } | null;
    if (!body || typeof body.text !== 'string' || (body.commentId != null && typeof body.commentId !== 'string')) {
      return NextResponse.json({ error: 'invalid_body', message: '`text` is required; `commentId` is a string.' }, { status: 400 });
    }

    const result = await replyToPostComment(postId, (body.commentId as string | undefined) || null, body.text, { actorId: userId });
    if (!result.ok) return refusal(result);
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.comments.reply', {
      body: { error: 'Failed to send the reply' },
      distinctId: userId,
    });
  }
}

/** PATCH: hide or unhide a comment, `{ commentId, hidden }` (`setPostCommentHidden`). */
export async function PATCH(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  let userId: string | undefined;
  const { postId } = await props.params;
  try {
    const auth = await verifyAuthAndSubscription(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const body = (await request
      .json()
      // error-reporting: log-only — an unreadable body is refused as invalid_body below.
      .catch(() => null)) as { commentId?: unknown; hidden?: unknown } | null;
    if (!body || typeof body.commentId !== 'string' || !body.commentId.trim() || typeof body.hidden !== 'boolean') {
      return NextResponse.json({ error: 'invalid_body', message: '`commentId` and a boolean `hidden` are required.' }, { status: 400 });
    }

    const result = await setPostCommentHidden(postId, body.commentId, body.hidden, { actorId: userId });
    if (!result.ok) return refusal(result);
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.comments.hide', {
      body: { error: 'Failed to change the comment' },
      distinctId: userId,
    });
  }
}
