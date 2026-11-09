import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { listPostComments, DEFAULT_COMMENTS_LIMIT } from '@/lib/comments/service';

/**
 * POST /api/internal/workspace/[workspaceId]/post-comments
 *
 * Called by the agent service (OIDC auth) for MCP `get_post(include_comments=True)`:
 * `listPostComments` in `src/lib/comments/service.ts`, the engine the web
 * panel and `GET /api/v1/posts/{id}/comments` share. Live from the network.
 *
 * Body: { actorId, postId, limit? (default 20), cursor? }
 * 200:  { ok, postId, platform, accountId, comments, nextCursor, reply,
 *         olderThanSearchWindow?, note?, cachedAt? } (the last three: X)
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
    const body = (await request.json()) as { actorId?: unknown; postId?: unknown; limit?: unknown; cursor?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId || typeof body.postId !== 'string' || !body.postId) {
      // error-reporting: log-only — the agent sent no actor or post; refused before any network call.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and postId are required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await listPostComments(
      body.postId,
      { actorId: body.actorId, workspaceId, surface: 'mcp' },
      {
        limit: typeof body.limit === 'number' ? body.limit : DEFAULT_COMMENTS_LIMIT,
        cursor: typeof body.cursor === 'string' ? body.cursor : null,
      },
    );
    if (!result.ok) {
      // error-reporting: log-only — the comments engine refused the read; get_post carries the code as commentsUnavailable.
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
    return serverErrorResponse(error, 'api.internal.post_comments', {
      body: { error: 'Failed to read comments.' },
      workspaceId,
    });
  }
}
