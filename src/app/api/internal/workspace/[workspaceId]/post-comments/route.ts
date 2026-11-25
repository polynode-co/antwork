import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { listPostComments, DEFAULT_COMMENTS_LIMIT } from '@/lib/comments/service';
import { commentsPostRefFrom } from '@/lib/comments/post-ref';

/**
 * POST /api/internal/workspace/[workspaceId]/post-comments
 *
 * Called by the agent service (OIDC auth) for MCP `get_post(include_comments=True)`:
 * `listPostComments` in `src/lib/comments/service.ts`, the engine the web
 * panel and `GET /api/v1/posts/{id}/comments` share. Live from the network.
 *
 * Body: { actorId, postId, limit? (default 20), cursor? }, or instead of
 *       `postId` { accountId, platformPostId }: an account's own post on its
 *       network, Antwork's or not, by the id fetch_platform_posts gave (#3367).
 * 200:  { ok, postId, platformPostId?, platform, accountId, comments, nextCursor, reply,
 *         olderThanSearchWindow?, note?, cachedAt? } (the last three: X)
 * 4xx:  { error: <code>, message, reason?, scopes? } — `post_not_found`, `not_own_post`,
 *       402 `comments_requires_upgrade`, `not_published`, `comments_unsupported`,
 *       `reconnect_for_comments`, `account_inactive`; 502 `platform_error`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown> & { actorId?: unknown; limit?: unknown; cursor?: unknown };
    const post = commentsPostRefFrom(body);
    if (typeof body.actorId !== 'string' || !body.actorId || !post) {
      // error-reporting: log-only — the agent sent no actor or post; refused before any network call.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and postId (or accountId and platformPostId) are required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await listPostComments(
      post,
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
