import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { replyToPostComment } from '@/lib/comments/service';
import { mcpCommentsRefusalBody } from '@/lib/comments/reconnect-link';
import { commentsPostRefFrom } from '@/lib/comments/post-ref';

/**
 * POST /api/internal/workspace/[workspaceId]/reply-comment
 *
 * Called by the agent service (OIDC auth) for MCP `reply_to_comment`:
 * `replyToPostComment` in `src/lib/comments/service.ts`, the engine the web
 * panel and `POST /api/v1/posts/{id}/comments` share. The reply goes out on
 * the network at once, in public.
 *
 * Body: { actorId, postId, commentId?, text }, or instead of `postId`
 *       { accountId, platformPostId }: an account's own post on its network,
 *       Antwork's or not, by the id fetch_platform_posts gave (#3367).
 * 200:  { ok, postId, platformPostId?, platform, comment }
 * 4xx:  { error: <code>, message, reason?, scopes?, nextStep?, reconnectUrl? } (`mcpCommentsRefusalBody`) — `post_not_found`, `account_not_found`, `not_own_post`, 402 `comments_requires_upgrade`,
 *       `not_published`, `comments_unsupported`, `reconnect_for_comments`,
 *       `account_inactive`, `invalid_text`; 502 `platform_error`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown> & { actorId?: unknown; commentId?: unknown; text?: unknown };
    const post = commentsPostRefFrom(body);
    if (
      typeof body.actorId !== 'string' ||
      !body.actorId ||
      !post ||
      typeof body.text !== 'string' ||
      (body.commentId != null && typeof body.commentId !== 'string')
    ) {
      // error-reporting: log-only — the agent sent no actor, post or text; nothing is posted.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'actorId, postId (or accountId and platformPostId) and text are required.' },
        { status: 400 },
      );
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await replyToPostComment(
      post,
      (body.commentId as string | undefined) || null,
      body.text,
      {
        actorId: body.actorId,
        workspaceId,
        surface: 'mcp',
        // A YouTube reply: the user's yes to this reply in their conversation (MCP `youtube_consent`).
        ...(body.youtubeConsent && typeof body.youtubeConsent === 'object'
          ? {
              youtubeConsent: {
                userConsented: (body.youtubeConsent as { userConsented?: unknown }).userConsented,
                client: typeof (body.youtubeConsent as { client?: unknown }).client === 'string' ? ((body.youtubeConsent as { client: string }).client) : null,
              },
            }
          : {}),
      },
    );
    if (!result.ok) {
      // error-reporting: log-only — the comments engine refused the reply; reply_to_comment returns the code to the model.
      return NextResponse.json(await mcpCommentsRefusalBody(result, body.actorId, workspaceId), { status: result.status });
    }
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.reply_comment', {
      body: { error: 'Failed to send the reply.' },
      workspaceId,
    });
  }
}
