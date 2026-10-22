import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { fetchPlatformPosts } from '@/lib/platforms/common/fetch-platform-posts';

/** The answers this route has always given for each refusal. */
const REFUSAL_STATUS = { account_not_found: 404, wrong_workspace: 403, inactive: 400, unsupported_platform: 400 } as const;

/**
 * POST /api/internal/workspace/[workspaceId]/fetch-posts
 *
 * Called by the agent service (OIDC auth) so the model can read an account's
 * voice from its posts: MCP `fetch_platform_posts` and `get_post_context`.
 * The read is `fetchPlatformPosts` (`src/lib/platforms/common/fetch-platform-posts.ts`),
 * the same function `POST /api/v1/accounts/{id}/platform-posts:fetch` uses,
 * with X's week-long cache.
 *
 * Body: { socialAccountId, platform, maxPosts? = 50 }
 * 200:  { posts, postCount }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;

  try {
    if (!(await verifyGoogleOidcRequest())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { socialAccountId, platform, maxPosts = 50 } = body;

    if (!socialAccountId || !platform) {
      return NextResponse.json(
        { error: 'Missing required fields: socialAccountId, platform' },
        { status: 400 }
      );
    }

    const outcome = await fetchPlatformPosts({ workspaceId, accountId: socialAccountId, platform, maxPosts });
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.message }, { status: REFUSAL_STATUS[outcome.reason] });
    }
    return NextResponse.json({ posts: outcome.posts, postCount: outcome.posts.length });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.fetch_posts', {
      body: { error: error instanceof Error ? error.message : 'Internal error' },
      workspaceId,
    });
  }
}
