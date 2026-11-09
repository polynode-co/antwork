import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { replyToPostComment } from '@/lib/comments/service';

/**
 * POST /api/internal/workspace/[workspaceId]/reply-comment
 *
 * Called by the agent service (OIDC auth) for MCP `reply_to_comment`:
 * `replyToPostComment` in `src/lib/comments/service.ts`, the engine the web
 * panel and `POST /api/v1/posts/{id}/comments` share. The reply goes out on
 * the network at once, in public.
 *
 * Body: { actorId, postId, commentId?, text }
 * 200:  { ok, postId, platform, comment }
 * 4xx:  { error: <code>, message, reason?, scopes? } — `post_not_found`, 402 `comments_requires_upgrade`,
 *       `not_published`, `comments_unsupported`, `reconnect_for_comments`,
 *       `account_inactive`, `invalid_text`; 502 `platform_error`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; postId?: unknown; commentId?: unknown; text?: unknown };
    if (
      typeof body.actorId !== 'string' ||
      !body.actorId ||
      typeof body.postId !== 'string' ||
      !body.postId ||
      typeof body.text !== 'string' ||
      (body.commentId != null && typeof body.commentId !== 'string')
    ) {
      // error-reporting: log-only — the agent sent no actor, post or text; nothing is posted.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId, postId and text are required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await replyToPostComment(
      body.postId,
      (body.commentId as string | undefined) || null,
      body.text,
      { actorId: body.actorId, workspaceId, surface: 'mcp' },
    );
    if (!result.ok) {
      // error-reporting: log-only — the comments engine refused the reply; reply_to_comment returns the code to the model.
      const { code, message, reason, scopes, userMessage, upgradeUrl, nextStep, status } = result;
      return NextResponse.json(
        {
          error: code,
          message,
          ...(reason ? { reason } : {}),
          ...(scopes ? { scopes } : {}),
          ...(userMessage ? { userMessage, upgradeUrl } : {}),
          ...(nextStep ? { nextStep } : {}),
        },
        { status },
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.reply_comment', {
      body: { error: 'Failed to send the reply.' },
      workspaceId,
    });
  }
}
