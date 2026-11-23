import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { setPostCommentHidden } from '@/lib/comments/service';

/**
 * POST /api/internal/workspace/[workspaceId]/hide-comment
 *
 * Called by the agent service (OIDC auth) for MCP `reply_to_comment(hide=…)`:
 * `setPostCommentHidden` in `src/lib/comments/service.ts`, the engine the web
 * panel and `PATCH /api/v1/posts/{id}/comments` share.
 *
 * Body: { actorId, postId, commentId, hidden }
 * 200:  { ok, postId, platform, commentId, hidden }
 * 4xx:  { error: <code>, message, reason?, scopes? } — `post_not_found`, 402 `comments_requires_upgrade`,
 *       `not_published`, `comments_unsupported`, `reconnect_for_comments`,
 *       `account_inactive`; 502 `platform_error`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; postId?: unknown; commentId?: unknown; hidden?: unknown };
    if (
      typeof body.actorId !== 'string' ||
      !body.actorId ||
      typeof body.postId !== 'string' ||
      !body.postId ||
      typeof body.commentId !== 'string' ||
      !body.commentId.trim() ||
      typeof body.hidden !== 'boolean'
    ) {
      // error-reporting: log-only — the agent sent no actor, post, comment or state; nothing changes.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'actorId, postId, commentId and a boolean hidden are required.' },
        { status: 400 },
      );
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await setPostCommentHidden(body.postId, body.commentId, body.hidden, {
      actorId: body.actorId,
      workspaceId,
      surface: 'mcp',
    });
    if (!result.ok) {
      // error-reporting: log-only — the comments engine refused; reply_to_comment returns the code to the model.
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
    return serverErrorResponse(error, 'api.internal.hide_comment', {
      body: { error: 'Failed to change the comment.' },
      workspaceId,
    });
  }
}
